// renderer.ts — Pure visual rendering, canvas transform, HUD & overlays for Rumble.
// Never touches network logic. Receives game state and UI state to draw.

import { FIELD, type RumblePlayer, type RumbleRules, type RumbleState, type Spark } from './game';

type Telemetry = {
  role?: string;
  roomCode?: string;
  peerCount?: number;
  packetSeqOut?: number;
  packetSeqIn?: number;
  droppedPackets?: number;
  authStateAgeMs?: number;
  migrationsCount?: number;
  migrationLatencyMs?: number | null;
  hostId?: string | null;
};

type DrawUI = {
  connectionLost?: boolean;
  waitingForHost?: boolean;
  showDebug?: boolean;
  touchControls?: boolean;
  telemetry?: Telemetry;
  sparks: Spark[];
};

const KEYBOARD_HINTS = [
  'WASD / Arrows → Move',
  'Space → Boost',
  'I → Debug HUD',
];
const TOUCH_HINTS = [
  'Stick → Move',
  'Hold BOOST → charge',
  'Release BOOST → dash',
];

export const RumbleRenderer = {
  create(canvas: HTMLCanvasElement, field: typeof FIELD = FIELD) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('A 2D canvas context is required to render Rumble');
    }
    const ctx: CanvasRenderingContext2D = context;
    const HUD_GAP = 10;
    const dropButton = { x: 18, y: 228, width: 200, height: 34 };
    const view = {
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      pixelRatio: 1,
    };

    function resize(): void {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = canvas.clientWidth || window.innerWidth;
      const cssHeight = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(cssWidth * dpr));
      canvas.height = Math.max(1, Math.round(cssHeight * dpr));
      view.pixelRatio = dpr;
      // Keep the arena at a constant width once it fits. On smaller viewports,
      // shrink it only as much as needed to keep the arena and side HUD visible.
      const horizontalPadding = 12;
      const verticalPadding = 24;
      ctx.save();
      ctx.font = '10px monospace';
      const hintWidth = Math.max(
        ...KEYBOARD_HINTS.map((hint) => ctx.measureText(hint).width),
        ...TOUCH_HINTS.map((hint) => ctx.measureText(hint).width),
      );
      ctx.font = 'bold 12px monospace';
      const nameWidth = ctx.measureText('Player 4').width + 24;
      ctx.restore();
      const uiWidth = Math.max(hintWidth, nameWidth);
      const panelRight =
        field.arenaX + field.arenaRadius + HUD_GAP + uiWidth;
      const halfWidth = Math.max(field.arenaRadius, panelRight - field.arenaX);
      const widthScale =
        (cssWidth - horizontalPadding * 2) / (halfWidth * 2);
      const heightScale =
        (cssHeight - verticalPadding * 2) / (field.arenaRadius * 2);
      view.scale = Math.min(1, Math.max(0, Math.min(widthScale, heightScale)));
      view.offsetX = (cssWidth - field.width * view.scale) / 2;
      view.offsetY = (cssHeight - field.height * view.scale) / 2;
    }

    function drawArena(): void {
      // Arena background
      ctx.beginPath();
      ctx.arc(field.arenaX, field.arenaY, field.arenaRadius, 0, Math.PI * 2);
      ctx.fillStyle = '#0f1629';
      ctx.fill();

      // Subtle arena grid
      ctx.save();
      ctx.beginPath();
      ctx.arc(field.arenaX, field.arenaY, field.arenaRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.lineWidth = 1;
      for (
        let x = field.arenaX - field.arenaRadius;
        x <= field.arenaX + field.arenaRadius;
        x += 36
      ) {
        ctx.beginPath();
        ctx.moveTo(x, field.arenaY - field.arenaRadius);
        ctx.lineTo(x, field.arenaY + field.arenaRadius);
        ctx.stroke();
      }
      for (
        let y = field.arenaY - field.arenaRadius;
        y <= field.arenaY + field.arenaRadius;
        y += 36
      ) {
        ctx.beginPath();
        ctx.moveTo(field.arenaX - field.arenaRadius, y);
        ctx.lineTo(field.arenaX + field.arenaRadius, y);
        ctx.stroke();
      }
      ctx.restore();

      // Danger band near edge
      ctx.beginPath();
      ctx.arc(
        field.arenaX,
        field.arenaY,
        field.arenaRadius - field.dangerBand / 2,
        0,
        Math.PI * 2,
      );
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.18)';
      ctx.lineWidth = field.dangerBand;
      ctx.stroke();

      // Inner boundary ring
      ctx.beginPath();
      ctx.arc(field.arenaX, field.arenaY, field.arenaRadius, 0, Math.PI * 2);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Outer glow
      ctx.beginPath();
      ctx.arc(
        field.arenaX,
        field.arenaY,
        field.arenaRadius + 5,
        0,
        Math.PI * 2,
      );
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.25)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    function drawTriangle(
      x: number,
      y: number,
      size: number,
      angle: number,
      color: string,
      alpha = 1,
    ): void {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size * 0.6, -size * 0.72);
      ctx.lineTo(-size * 0.6, size * 0.72);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    function drawPlayers(players: RumblePlayer[], rules: RumbleRules): void {
      for (const p of players) {
        // Elimination explosion burst
        if (p.burstT > 0) {
          const prog = 1 - p.burstT / 700;
          ctx.beginPath();
          ctx.arc(p.burstX, p.burstY, prog * 70, 0, Math.PI * 2);
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = (1 - prog) * 0.9;
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        if (!p.alive) {
          // Ghost respawning in arena center
          if (p.respawnTimer > 0 && p.lives > 0) {
            const pulse = 0.12 + 0.12 * Math.sin(Date.now() / 120);
            drawTriangle(
              field.arenaX,
              field.arenaY,
              field.playerSize * 0.75,
              p.angle,
              p.color,
              pulse,
            );
          }
          continue;
        }

        const color = p.hitFlash > 0 ? '#ffffff' : p.color;
        drawTriangle(p.x, p.y, field.playerSize, p.angle, color);

        const chargeProg = Math.min(
          1,
          (p.boostChargeMs || 0) / rules.maxChargeMs,
        );
        if (chargeProg > 0) {
          ctx.beginPath();
          ctx.arc(
            p.x,
            p.y,
            field.playerRadius + 10,
            -Math.PI / 2,
            -Math.PI / 2 + chargeProg * Math.PI * 2,
          );
          ctx.strokeStyle = chargeProg >= 1 ? '#fbbf24' : '#f8fafc';
          ctx.globalAlpha = 0.4 + chargeProg * 0.6;
          ctx.lineWidth = 2 + chargeProg * 3;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Cooldown indicator arc
        if (p.hitCooldown > 0) {
          const prog = 1 - Math.max(0, p.hitCooldown) / rules.boostCooldownMs;
          ctx.beginPath();
          ctx.arc(
            p.x,
            p.y,
            field.playerRadius + 5,
            -Math.PI / 2,
            -Math.PI / 2 + prog * Math.PI * 2,
          );
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Nameplate
        ctx.textAlign = 'center';
        ctx.font = '10px monospace';
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.85;
        ctx.fillText(p.name, p.x, p.y - field.playerSize - 5);
        ctx.globalAlpha = 1;

        // Lives indicators
        const dotGap = 8;
        const dotY = p.y - field.playerSize - 16;
        const dotXStart = p.x - ((rules.lives - 1) * dotGap) / 2;
        for (let i = 0; i < rules.lives; i++) {
          ctx.beginPath();
          ctx.arc(dotXStart + i * dotGap, dotY, 3, 0, Math.PI * 2);
          ctx.fillStyle = i < p.lives ? p.color : 'rgba(255, 255, 255, 0.12)';
          ctx.fill();
        }
      }
    }

    function drawHUD(
      players: RumblePlayer[],
      roundWins: number[],
      rules: RumbleRules,
      hints: string[],
    ): void {
      const panelX = field.arenaX + field.arenaRadius + HUD_GAP;
      const lineHeight = 24;
      let y = 44;

      ctx.textAlign = 'left';
      for (const p of players) {
        const wins = roundWins[p.id] || 0;
        const stars =
          '★'.repeat(wins) +
          '☆'.repeat(Math.max(0, rules.roundsToWin - wins));

        ctx.fillStyle = p.color;
        ctx.font = 'bold 12px monospace';
        ctx.fillText(p.name, panelX, y);
        ctx.font = '10px monospace';
        ctx.fillText(stars, panelX, y + 12);
        y += lineHeight;
      }

      ctx.textAlign = 'left';
      ctx.font = '10px monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      hints.forEach((hint, i) => {
        ctx.fillText(hint, panelX, y + 8 + i * 14);
      });
    }

    function drawDebugOverlay(telemetry: Telemetry = {}): void {
      const x = 18;
      let y = 30;
      const lineHeight = 16;
      const boxW = 280;
      const boxH = 207;

      ctx.save();
      ctx.fillStyle = 'rgba(6, 10, 18, 0.85)';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.fillRect(x - 8, y - 18, boxW, boxH);
      ctx.strokeRect(x - 8, y - 18, boxW, boxH);

      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'left';
      ctx.fillText('[NETWORK TELEMETRY] (I to close)', x, y);
      y += lineHeight + 2;

      ctx.font = '11px monospace';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`Role: ${telemetry.role || 'STANDALONE'}`, x, y);
      y += lineHeight;

      ctx.fillText(`Room: ${telemetry.roomCode || 'N/A'}`, x, y);
      y += lineHeight;

      ctx.fillText(`Peers Connected: ${telemetry.peerCount ?? 0}`, x, y);
      y += lineHeight;

      ctx.fillText(
        `Packet Seq Out/In: ${telemetry.packetSeqOut ?? 0} / ${telemetry.packetSeqIn ?? 0}`,
        x,
        y,
      );
      y += lineHeight;

      ctx.fillText(
        `Dropped/Gapped Packets: ${telemetry.droppedPackets ?? 0}`,
        x,
        y,
      );
      y += lineHeight;

      // Auth state age with latency threshold coloring
      const age = telemetry.authStateAgeMs ?? 0;
      const ageColor =
        age > 500 ? '#f87171' : age > 150 ? '#facc15' : '#4ade80';
      ctx.fillStyle = ageColor;
      ctx.fillText(`State Age: ${age} ms`, x, y);
      y += lineHeight;

      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`Host Migrations: ${telemetry.migrationsCount ?? 0}`, x, y);
      y += lineHeight;
      const host = telemetry.hostId ? String(telemetry.hostId).slice(-6) : 'N/A';
      ctx.fillText(`Host ID: ${host}`, x, y);
      y += lineHeight;
      const latency = telemetry.migrationLatencyMs;
      ctx.fillStyle = latency == null ? '#94a3b8' : '#e8b44a';
      ctx.fillText(
        `Migration Latency: ${latency == null ? '—' : `${latency} ms`}`,
        x,
        y,
      );
      ctx.restore();
    }

    function drawOverlays(state: RumbleState, ui: DrawUI): void {
      if (ui.connectionLost) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.76)';
        ctx.fillRect(0, 0, field.width, field.height);
        ctx.textAlign = 'center';
        ctx.font = 'bold 28px monospace';
        ctx.fillStyle = '#f87171';
        ctx.fillText('Connection lost', field.width / 2, field.height / 2 - 10);
        ctx.font = '14px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          'Waiting to reconnect…',
          field.width / 2,
          field.height / 2 + 28,
        );
        return;
      }

      if (ui.waitingForHost) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillRect(0, 0, field.width, field.height);
        ctx.textAlign = 'center';
        ctx.font = 'bold 26px monospace';
        ctx.fillStyle = '#e8b44a';
        ctx.fillText('Waiting for host…', field.width / 2, field.height / 2);
        return;
      }

      if (state.gameOver) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
        ctx.fillRect(0, 0, field.width, field.height);
        ctx.textAlign = 'center';
        ctx.font = 'bold 46px monospace';
        const winner = state.players.find((p) => p.id === state.gameWinnerId);
        ctx.fillStyle = winner ? winner.color : '#f1f5f9';
        ctx.fillText('GAME OVER', field.width / 2, field.height / 2 - 48);
        ctx.font = '22px monospace';
        ctx.fillStyle = '#f1f5f9';
        ctx.fillText(
          `${winner ? winner.name : 'Nobody'} wins the match!`,
          field.width / 2,
          field.height / 2 + 8,
        );
        ctx.font = '13px monospace';
        ctx.fillStyle = '#64748b';
        ctx.fillText(
          ui.touchControls
            ? 'Tap to play again'
            : 'Press R or click to play again',
          field.width / 2,
          field.height / 2 + 50,
        );
        return;
      }

      if (state.roundOver) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(0, 0, field.width, field.height);
        ctx.textAlign = 'center';
        ctx.font = 'bold 32px monospace';
        const winner = state.players.find((p) => p.id === state.roundWinnerId);
        ctx.fillStyle = winner ? winner.color : '#f1f5f9';
        ctx.fillText(
          `${winner ? winner.name : 'Nobody'} wins the round!`,
          field.width / 2,
          field.height / 2 - 12,
        );
        ctx.font = '13px monospace';
        ctx.fillStyle = '#94a3b8';
        const secs = Math.ceil(state.roundEndTimer / 1000);
        ctx.fillText(
          ui.touchControls
            ? `Next round in ${secs}s  ·  tap to skip`
            : `Next round in ${secs}s  ·  R to skip`,
          field.width / 2,
          field.height / 2 + 28,
        );
      }
    }

    function drawSparks(sparks: Spark[] = []): void {
      for (const s of sparks) {
        const alpha = Math.max(0, s.life / s.maxLife);
        ctx.save();
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius * alpha, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.globalAlpha = alpha;
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 6;
        ctx.fill();
        ctx.restore();
      }
    }

    function drawSimulateDropButton(): void {
      const r = dropButton;
      ctx.fillStyle = 'rgba(127, 29, 29, 0.9)';
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1;
      ctx.fillRect(r.x, r.y, r.width, r.height);
      ctx.strokeRect(r.x, r.y, r.width, r.height);
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Simulate Host Drop', r.x + r.width / 2, r.y + 21);
    }

    function getSimulateDropButtonRect() {
      return {
        x: view.offsetX + dropButton.x * view.scale,
        y: view.offsetY + dropButton.y * view.scale,
        width: dropButton.width * view.scale,
        height: dropButton.height * view.scale,
      };
    }

    function draw(state: RumbleState, ui: DrawUI): void {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#060610';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.setTransform(
        view.scale * view.pixelRatio,
        0,
        0,
        view.scale * view.pixelRatio,
        view.offsetX * view.pixelRatio,
        view.offsetY * view.pixelRatio,
      );

      drawArena();
      drawSparks(ui.sparks);
      drawPlayers(state.players, state.rules);
      drawHUD(
        state.players,
        state.roundWins,
        state.rules,
        ui.touchControls ? TOUCH_HINTS : KEYBOARD_HINTS,
      );
      drawOverlays(state, ui);

      if (ui.showDebug) {
        drawDebugOverlay(ui.telemetry);
        if (ui.telemetry?.role === 'HOST') {
          drawSimulateDropButton();
        }
      }
    }

    window.addEventListener('resize', resize);
    resize();

    return {
      resize,
      draw,
      getSimulateDropButtonRect,
    };
  },
};
