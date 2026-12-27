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
  hudLeft?: number;
  hudTop?: number;
  telemetry?: Telemetry;
  sparks: Spark[];
};

type Star = {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  phase: number;
  speed: number;
};

type Mote = {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  phase: number;
  drift: number;
};

const BACKDROP_TILE = { width: 1600, height: 1000 };

function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeStars(count: number): Star[] {
  const random = makeRandom(0x5eed1234);
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      x: random() * BACKDROP_TILE.width,
      y: random() * BACKDROP_TILE.height,
      radius: 0.6 + random() * 1.3,
      alpha: 0.18 + random() * 0.42,
      phase: random() * Math.PI * 2,
      speed: 0.0006 + random() * 0.0018,
    });
  }
  return stars;
}

function makeMotes(count: number): Mote[] {
  const random = makeRandom(0xc0ffee);
  const motes: Mote[] = [];
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * 0.9;
    motes.push({
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      radius: 0.8 + random() * 1.6,
      alpha: 0.1 + random() * 0.22,
      phase: random() * Math.PI * 2,
      drift: 0.0001 + random() * 0.0003,
    });
  }
  return motes;
}

const BACKDROP_STARS = makeStars(90);
const ARENA_MOTES = makeMotes(40);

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
    const dropButton = {
      x: field.width - 220,
      y: 228,
      width: 200,
      height: 34,
    };
    const view = {
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      pixelRatio: 1,
      cssWidth: 0,
      cssHeight: 0,
    };
    // World drawing is zoomed and centered on the followed player.
    const CAMERA_ZOOM = 1.6;
    const CAMERA_FOLLOW_MS = 110;
    const camera: { x: number; y: number } = {
      x: field.arenaX,
      y: field.arenaY,
    };
    let lastCameraTime = 0;
    let cameraInitialized = false;

    function updateCamera(state: RumbleState): void {
      const local = state.players.find(
        (p) => p.id === state.localPlayerId && p.alive,
      );
      const targetX = local ? local.x : field.arenaX;
      const targetY = local ? local.y : field.arenaY;

      const now = performance.now();
      const dt = cameraInitialized ? Math.min(now - lastCameraTime, 100) : 0;
      lastCameraTime = now;
      const ease = dt === 0 ? 1 : 1 - Math.exp(-dt / CAMERA_FOLLOW_MS);
      camera.x += (targetX - camera.x) * ease;
      camera.y += (targetY - camera.y) * ease;
      cameraInitialized = true;
    }

    function drawBackground(now: number): void {
      ctx.setTransform(view.pixelRatio, 0, 0, view.pixelRatio, 0, 0);
      const width = canvas.width / view.pixelRatio;
      const height = canvas.height / view.pixelRatio;

      const base = ctx.createLinearGradient(0, 0, width, height);
      base.addColorStop(0, '#0b0c1e');
      base.addColorStop(0.55, '#070819');
      base.addColorStop(1, '#030308');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      const parallaxX = (camera.x - field.arenaX) * view.scale * CAMERA_ZOOM * 0.1;
      const parallaxY = (camera.y - field.arenaY) * view.scale * CAMERA_ZOOM * 0.1;
      const nebulaX = width * 0.3 - parallaxX * 0.4 + Math.sin(now * 0.00007) * 60;
      const nebulaY = height * 0.35 - parallaxY * 0.4;
      const nebula = ctx.createRadialGradient(
        nebulaX,
        nebulaY,
        0,
        nebulaX,
        nebulaY,
        Math.max(width, height) * 0.6,
      );
      nebula.addColorStop(0, 'rgba(79, 70, 229, 0.16)');
      nebula.addColorStop(1, 'rgba(79, 70, 229, 0)');
      ctx.fillStyle = nebula;
      ctx.fillRect(0, 0, width, height);

      const emberX = width * 0.78 + parallaxX * 0.3;
      const emberY = height * 0.72 + parallaxY * 0.3;
      const ember = ctx.createRadialGradient(
        emberX,
        emberY,
        0,
        emberX,
        emberY,
        Math.max(width, height) * 0.45,
      );
      ember.addColorStop(0, 'rgba(14, 165, 233, 0.1)');
      ember.addColorStop(1, 'rgba(14, 165, 233, 0)');
      ctx.fillStyle = ember;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = '#c7d2fe';
      for (const star of BACKDROP_STARS) {
        const twinkle =
          star.alpha *
          (0.55 + 0.45 * Math.sin(now * star.speed + star.phase));
        const startX =
          (((star.x - parallaxX) % BACKDROP_TILE.width) +
            BACKDROP_TILE.width) %
          BACKDROP_TILE.width;
        const startY =
          (((star.y - parallaxY) % BACKDROP_TILE.height) +
            BACKDROP_TILE.height) %
          BACKDROP_TILE.height;
        for (
          let x = startX - BACKDROP_TILE.width;
          x <= width;
          x += BACKDROP_TILE.width
        ) {
          for (
            let y = startY - BACKDROP_TILE.height;
            y <= height;
            y += BACKDROP_TILE.height
          ) {
            ctx.beginPath();
            ctx.arc(x, y, star.radius, 0, Math.PI * 2);
            ctx.globalAlpha = twinkle;
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawArenaMotes(now: number): void {
      for (const mote of ARENA_MOTES) {
        const drift = mote.phase + now * mote.drift;
        const x =
          field.arenaX +
          (mote.x + Math.sin(drift) * 0.02) * field.arenaRadius;
        const y =
          field.arenaY +
          (mote.y + Math.cos(drift * 0.8) * 0.02) * field.arenaRadius;
        const alpha =
          mote.alpha * (0.7 + 0.3 * Math.sin(now * 0.001 + mote.phase));
        ctx.beginPath();
        ctx.arc(x, y, mote.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(165, 180, 252, ${alpha})`;
        ctx.fill();
      }
    }

    function resize(): void {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = canvas.clientWidth || window.innerWidth;
      const cssHeight = canvas.clientHeight || window.innerHeight;
      view.cssWidth = cssWidth;
      view.cssHeight = cssHeight;
      canvas.width = Math.max(1, Math.round(cssWidth * dpr));
      canvas.height = Math.max(1, Math.round(cssHeight * dpr));
      view.pixelRatio = dpr;
      // Keep the arena at a constant width once it fits; shrink only as much
      // as needed on smaller viewports. The HUD now floats above the arena.
      const horizontalPadding = 12;
      const verticalPadding = 24;
      const halfWidth = field.arenaRadius;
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
        let x = field.arenaX - field.arenaRadius - 36;
        x <= field.arenaX + field.arenaRadius;
        x += 36
      ) {
        ctx.beginPath();
        ctx.moveTo(x, field.arenaY - field.arenaRadius);
        ctx.lineTo(x, field.arenaY + field.arenaRadius);
        ctx.stroke();
      }
      for (
        let y = field.arenaY - field.arenaRadius - 36;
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

    function damageColor(damage: number): string {
      if (damage >= 150) return '#f87171';
      if (damage >= 80) return '#fbbf24';
      if (damage >= 30) return '#f8fafc';
      return 'rgba(226, 232, 240, 0.7)';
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
          const barWidth = field.playerSize * 2;
          const barHeight = 5;
          const barX = p.x - barWidth / 2;
          const barY = p.y + field.playerRadius + 6;

          ctx.globalAlpha = 0.35;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.fillRect(barX, barY, barWidth, barHeight);
          ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
          ctx.lineWidth = 1;
          ctx.strokeRect(barX, barY, barWidth, barHeight);

          ctx.globalAlpha = 0.4 + chargeProg * 0.6;
          ctx.fillStyle = chargeProg >= 1 ? '#fbbf24' : '#f8fafc';
          ctx.fillRect(barX, barY, barWidth * chargeProg, barHeight);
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

        // Name centered beneath the life dots, damage follows the name
        const nameY = p.y - field.playerSize - 5;
        const damageLabel = `${Math.round(p.damage)}%`;
        const nameGap = 8;
        const dotGap = 8;
        ctx.textAlign = 'left';
        ctx.font = '10px monospace';
        const nameWidth = ctx.measureText(p.name).width;
        const dotsX = p.x - field.playerSize;
        const labelX = dotsX;

        ctx.font = '10px monospace';
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.85;
        ctx.fillText(p.name, labelX, nameY);
        ctx.globalAlpha = 1;

        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = damageColor(p.damage);
        ctx.fillText(damageLabel, labelX + nameWidth + nameGap, nameY);

        // Lives indicators
        const dotY = p.y - field.playerSize - 22;
        const dotXStart = labelX + 3;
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
      hudLeft?: number,
      hudTop?: number,
    ): void {
      const desktop = view.cssWidth >= 800;
      const left = hudLeft ?? (desktop ? 24 : 18);
      const nameSize = desktop ? 22 : 16;
      const detailSize = desktop ? 16 : 13;
      const hintSize = desktop ? 14 : 12;
      const rowGap = desktop ? 56 : 44;
      const detailGap = desktop ? 22 : 17;
      const hintGap = desktop ? 20 : 16;
      // Start below the top-left Exit button.
      let y = hudTop ?? (desktop ? 84 : 74);
      ctx.save();
      ctx.textAlign = 'left';
      players.forEach((p) => {
        const wins = roundWins[p.id] || 0;
        const stars =
          '★'.repeat(wins) +
          '☆'.repeat(Math.max(0, rules.roundsToWin - wins));

        ctx.globalAlpha = 0.85;
        ctx.fillStyle = p.color;
        ctx.font = `bold ${nameSize}px monospace`;
        ctx.fillText(p.name, left, y);
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = damageColor(p.damage);
        ctx.font = `${detailSize}px monospace`;
        ctx.fillText(`${stars}  ${Math.round(p.damage)}%`, left, y + detailGap);
        y += rowGap;
      });
      ctx.globalAlpha = desktop ? 0.4 : 0.32;
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `${hintSize}px monospace`;
      hints.forEach((hint, i) => {
        ctx.fillText(
          hint,
          left,
          view.cssHeight - 14 - (hints.length - 1 - i) * hintGap,
        );
      });
      ctx.restore();
    }

    function drawDebugOverlay(telemetry: Telemetry = {}): void {
      const x = field.width - 292;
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
      updateCamera(state);
      const now = performance.now();
      drawBackground(now);

      ctx.setTransform(
        view.scale * view.pixelRatio,
        0,
        0,
        view.scale * view.pixelRatio,
        view.offsetX * view.pixelRatio,
        view.offsetY * view.pixelRatio,
      );

      // World space: zoom into the arena around the followed player. HUD and
      // overlays are drawn afterwards in fixed stage space.
      ctx.save();
      ctx.translate(field.arenaX, field.arenaY);
      ctx.scale(CAMERA_ZOOM, CAMERA_ZOOM);
      ctx.translate(-camera.x, -camera.y);
      drawArena();
      drawArenaMotes(now);
      drawSparks(ui.sparks);
      drawPlayers(state.players, state.rules);
      ctx.restore();

      // HUD uses screen pixels so it stays visible and readable when the
      // stage is wider than a mobile viewport and centered off-screen.
      ctx.setTransform(view.pixelRatio, 0, 0, view.pixelRatio, 0, 0);
      drawHUD(
        state.players,
        state.roundWins,
        state.rules,
        ui.touchControls ? TOUCH_HINTS : KEYBOARD_HINTS,
        ui.hudLeft,
        ui.hudTop,
      );
      ctx.setTransform(
        view.scale * view.pixelRatio,
        0,
        0,
        view.scale * view.pixelRatio,
        view.offsetX * view.pixelRatio,
        view.offsetY * view.pixelRatio,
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
