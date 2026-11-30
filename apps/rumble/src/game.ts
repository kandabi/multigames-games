// game.ts — Game rules, physics, AI, audio and state synchronization for Rumble.
// Never references WebSockets or WebRTC directly. Receives inputs & network sync snapshots.

export const FIELD = Object.freeze({
  width: 960,
  height: 540,
  arenaX: 480,
  arenaY: 270,
  arenaRadius: 331,
  dangerBand: 24,
  playerRadius: 24,
  playerSize: 30,
});

export type PlayerInput = {
  mx: number;
  my: number;
  boost?: boolean;
  hit?: boolean;
  cancelBoost?: boolean;
};

export type RosterConfig = {
  id: number;
  name: string;
  isHuman: boolean;
  isCPU: boolean;
  difficulty?: string;
  sessionPlayerId?: string;
};

export type RumbleRules = {
  moveAccel: number;
  maxSpeed: number;
  turnRate: number;
  boostSpeed: number;
  boostImpulse: number;
  knockbackImpulse: number;
  maxChargeMs: number;
  tapChargeMs: number;
  boostImpulseGain: number;
  boostSpeedGain: number;
  knockbackGain: number;
  damageSpeedThreshold: number;
  damagePerSpeed: number;
  frontArcDot: number;
  boostDamage: number;
  boostDamageGain: number;
  maxDamage: number;
  damageIntervalMs: number;
  knockbackDamageScale: number;
  knockbackDamageCap: number;
  boostActiveMs: number;
  knockbackMs: number;
  knockbackSpeedCap: number;
  knockbackControl: number;
  chargeTurnPenalty: number;
  chargeFrictionGain: number;
  friction: number;
  boostCooldownMs: number;
  roundsToWin: number;
  roundEndMs: number;
  respawnMs: number;
  lives: number;
  correctionRate: number;
  snapDistance: number;
  colors: string[];
  defaultNames: string[];
};

type CpuProfile = {
  accelScale: number;
  speedScale: number;
  boostRange: number;
  knockbackTaken: number;
  respawnMs: number;
  wanderMinMs: number;
  wanderMaxMs: number;
};

export type RumblePlayer = {
  id: number;
  sessionPlayerId: string;
  name: string;
  color: string;
  isHuman: boolean;
  isCPU: boolean;
  difficulty: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  lives: number;
  alive: boolean;
  hasLeft: boolean;
  hitCooldown: number;
  respawnTimer: number;
  hitFlash: number;
  damage: number;
  damageCooldown: number;
  boostHeld: boolean;
  boostChargeMs: number;
  boostPower: number;
  boostActiveMs: number;
  knockbackMs: number;
  aiWanderAngle: number;
  aiWanderTimer: number;
  burstX: number;
  burstY: number;
  burstT: number;
};

export type RumbleState = {
  players: RumblePlayer[];
  roundWins: number[];
  roundActive: boolean;
  roundOver: boolean;
  gameOver: boolean;
  roundWinnerId: number;
  gameWinnerId: number;
  roundEndTimer: number;
  authoritative: boolean;
  localPlayerId: number;
  rules: RumbleRules;
};

export type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  radius: number;
  life: number;
  maxLife: number;
};

type PlayerSnapshot = {
  id: number;
  name: string;
  color: string;
  sessionPlayerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  lives: number;
  alive: boolean;
  respawnTimer: number;
  cooldown: number;
  flash: number;
  damage: number;
  damageCooldown: number;
  boostActive: number;
  knockback: number;
  charge: number;
  boost: number;
};

export type Snapshot = {
  players: PlayerSnapshot[];
  roundWins: number[];
  roundActive: boolean;
  roundOver: boolean;
  gameOver: boolean;
  roundWinnerId: number;
  gameWinnerId: number;
  roundEndTimer: number;
};

type SpawnPoint = {
  x: number;
  y: number;
  angle: number;
};

export const RumbleGame = {
  FIELD,

  create() {
    const field = this.FIELD;
    const rules: RumbleRules = {
      moveAccel: 0.55,
      maxSpeed: 5.5,
      turnRate: 6,
      boostSpeed: 14.0,
      boostImpulse: 10.0,
      knockbackImpulse: 12.0,
      maxChargeMs: 2000,
      tapChargeMs: 100,
      boostImpulseGain: 1.5,
      boostSpeedGain: 1,
      knockbackGain: 1,
      damageSpeedThreshold: 2,
      damagePerSpeed: 1.2,
      frontArcDot: 0.5,
      boostDamage: 18,
      boostDamageGain: 2.5,
      maxDamage: 999,
      damageIntervalMs: 250,
      knockbackDamageScale: 50,
      knockbackDamageCap: 2.5,
      boostActiveMs: 200,
      knockbackMs: 450,
      knockbackSpeedCap: 16,
      knockbackControl: 0.3,
      chargeTurnPenalty: 0.6,
      chargeFrictionGain: 0.06,
      friction: 0.9,
      boostCooldownMs: 800,
      roundsToWin: 3,
      roundEndMs: 2800,
      respawnMs: 1400,
      lives: 3,
      correctionRate: 0.25,
      snapDistance: 60,
      colors: ['#38bdf8', '#f87171', '#4ade80', '#facc15'],
      defaultNames: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
    };

    const cpuProfiles: Record<string, CpuProfile> = {
      easy: {
        accelScale: 0.6,
        speedScale: 0.7,
        boostRange: 45,
        knockbackTaken: 1.5,
        respawnMs: 2000,
        wanderMinMs: 900,
        wanderMaxMs: 1600,
      },
      medium: {
        accelScale: 0.85,
        speedScale: 0.9,
        boostRange: 65,
        knockbackTaken: 1.2,
        respawnMs: 1700,
        wanderMinMs: 700,
        wanderMaxMs: 1300,
      },
    };

    const defaultCpuProfile: CpuProfile = {
      accelScale: 1,
      speedScale: 1,
      boostRange: 75,
      knockbackTaken: 1,
      respawnMs: rules.respawnMs,
      wanderMinMs: 600,
      wanderMaxMs: 1200,
    };

    function getCpuProfile(player: RumblePlayer): CpuProfile {
      return cpuProfiles[player.difficulty] ?? defaultCpuProfile;
    }

    const state: RumbleState = {
      players: [],
      roundWins: [0, 0, 0, 0],
      roundActive: false,
      roundOver: false,
      gameOver: false,
      roundWinnerId: -1,
      gameWinnerId: -1,
      roundEndTimer: 0,
      authoritative: true, // true if local simulation drives physics (host or single-player)
      localPlayerId: 0,
      rules,
    };

    // Accumulated snap-correction offsets for dead-reckoning peers
    const peerCorrections = new Map<number, { x: number; y: number }>();

    // Array of active spark particles
    const sparks: Spark[] = [];

    // ── Audio (synthesized inline, no external files) ────────────────────────
    let audioCtx: AudioContext | null = null;
    let noiseBuffer: AudioBuffer | null = null;
    let audioUnlocked = false;

    function getAudioContext(): AudioContext | null {
      if (audioCtx) return audioCtx;
      type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
      const Ctor = window.AudioContext || (window as AudioWindow).webkitAudioContext;
      if (!Ctor) return null;
      try {
        audioCtx = new Ctor();
      } catch {
        return null;
      }
      const length = Math.floor(audioCtx.sampleRate * 0.5);
      noiseBuffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        samples[i] = Math.random() * 2 - 1;
      }
      return audioCtx;
    }

    function unlockAudio(): void {
      if (audioUnlocked) return;
      const ctx = getAudioContext();
      if (!ctx) return;
      audioUnlocked = true;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    }

    window.addEventListener('keydown', unlockAudio, { passive: true });
    window.addEventListener('pointerdown', unlockAudio, { passive: true });

    function playTone(
      type: OscillatorType,
      from: number,
      to: number,
      duration: number,
      volume: number,
      filterFreq: number,
    ): void {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = type;
      osc.frequency.setValueAtTime(from, now);
      osc.frequency.exponentialRampToValueAtTime(to, now + duration);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      osc.connect(gain);
      gain.connect(filter);
      filter.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    function playNoise(duration: number, volume: number, startFreq: number): void {
      const ctx = getAudioContext();
      if (!ctx || !noiseBuffer) return;
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      source.buffer = noiseBuffer;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(startFreq, now);
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(200, startFreq * 0.3),
        now + duration,
      );
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start(now);
      source.stop(now + duration);
    }

    function playHitSound(intensity: number): void {
      if (!audioUnlocked) return;
      const strength = Math.min(1.4, Math.max(0.4, intensity / 8));
      playTone('triangle', 190 * strength, 60, 0.13, 0.22 * strength, 1800);
      playNoise(0.09, 0.12 * strength, 1200);
    }

    function playEliminationSound(): void {
      if (!audioUnlocked) return;
      playTone('sawtooth', 340, 70, 0.42, 0.26, 1200);
      playNoise(0.36, 0.16, 1800);
    }

    function addSparks(
      x: number,
      y: number,
      count: number,
      color1: string,
      color2: string,
    ): void {
      for (let k = 0; k < count; k++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.5 + Math.random() * 5.5;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: Math.random() > 0.5 ? color1 : color2,
          radius: 2 + Math.random() * 2.5,
          life: 300 + Math.random() * 250,
          maxLife: 550,
        });
      }
    }

    function updateSparks(dtMs: number): void {
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life -= dtMs;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.94;
        s.vy *= 0.94;
      }
    }

    function spawnRing(count: number): SpawnPoint[] {
      const total = Math.max(count, 4);
      return Array.from({ length: total }, (_, i) => {
        const a = (i / total) * Math.PI * 2 - Math.PI / 2;
        return {
          x: field.arenaX + Math.cos(a) * field.arenaRadius * 0.45,
          y: field.arenaY + Math.sin(a) * field.arenaRadius * 0.45,
          angle: a + Math.PI,
        };
      });
    }

    function makePlayer(
      id: number,
      name: string,
      color: string,
      isHuman: boolean,
      isCPU: boolean,
      sessionPlayerId = '',
      difficulty = '',
    ): RumblePlayer {
      return {
        id,
        sessionPlayerId,
        name,
        color,
        isHuman,
        isCPU,
        difficulty,
        x: field.arenaX,
        y: field.arenaY,
        vx: 0,
        vy: 0,
        angle: 0,
        lives: rules.lives,
        alive: true,
        hasLeft: false,
        hitCooldown: 0,
        respawnTimer: 0,
        hitFlash: 0,
        damage: 0,
        damageCooldown: 0,
        boostHeld: false,
        boostChargeMs: 0,
        boostPower: 0,
        boostActiveMs: 0,
        knockbackMs: 0,
        aiWanderAngle: Math.random() * Math.PI * 2,
        aiWanderTimer: 0,
        burstX: 0,
        burstY: 0,
        burstT: 0,
      };
    }

    function initRoster(rosterConfig: RosterConfig[]): void {
      // Preserve existing roundWins if same players
      const oldWins = new Map<string | number, number>(
        state.players.map((p) => [
          p.sessionPlayerId || p.id,
          state.roundWins[p.id] || 0,
        ]),
      );

      state.players = rosterConfig.map((cfg, i) =>
        makePlayer(
          cfg.id,
          cfg.name,
          rules.colors[i % rules.colors.length],
          cfg.isHuman,
          cfg.isCPU,
          cfg.sessionPlayerId || '',
          cfg.difficulty || '',
        ),
      );

      state.roundWins = state.players.map(
        (p) => oldWins.get(p.sessionPlayerId || p.id) || 0,
      );
      resetRound();
    }

    function updateRosterPreservingState(rosterConfig: RosterConfig[]): void {
      const positions = spawnRing(4);
      const newPlayers: RumblePlayer[] = [];

      rosterConfig.forEach((cfg, i) => {
        const existing = state.players.find(
          (p) =>
            (cfg.sessionPlayerId &&
              p.sessionPlayerId === cfg.sessionPlayerId) ||
            p.id === cfg.id,
        );
        if (existing) {
          existing.id = cfg.id;
          existing.name = cfg.name;
          existing.isHuman = cfg.isHuman;
          existing.isCPU = cfg.isCPU;
          existing.difficulty = cfg.difficulty || '';
          existing.sessionPlayerId = cfg.sessionPlayerId || '';
          existing.color = rules.colors[i % rules.colors.length];
          if (existing.hasLeft) {
            const pos = positions[cfg.id] || {
              x: field.arenaX,
              y: field.arenaY,
              angle: 0,
            };
            existing.hasLeft = false;
            existing.alive = true;
            existing.lives = rules.lives;
            existing.respawnTimer = 0;
            existing.hitCooldown = 0;
            existing.hitFlash = 0;
            existing.damage = 0;
            existing.damageCooldown = 0;
            existing.boostActiveMs = 0;
            existing.knockbackMs = 0;
            existing.burstT = 0;
            existing.vx = 0;
            existing.vy = 0;
            existing.x = pos.x;
            existing.y = pos.y;
            existing.angle = pos.angle;
          }
          newPlayers.push(existing);
        } else {
          const pos = positions[cfg.id] || {
            x: field.arenaX,
            y: field.arenaY,
            angle: 0,
          };
          const p = makePlayer(
            cfg.id,
            cfg.name,
            rules.colors[i % rules.colors.length],
            cfg.isHuman,
            cfg.isCPU,
            cfg.sessionPlayerId || '',
            cfg.difficulty || '',
          );
          p.x = pos.x;
          p.y = pos.y;
          p.angle = pos.angle;
          p.alive = true;
          p.lives = rules.lives;
          newPlayers.push(p);
        }
      });

      state.players = newPlayers;
      if (state.roundWins.length < state.players.length) {
        while (state.roundWins.length < state.players.length) {
          state.roundWins.push(0);
        }
      }
    }

    function resetRound(): void {
      const positions = spawnRing(Math.max(state.players.length, 4));
      state.players.forEach((p, i) => {
        const pos = positions[p.id] ||
          positions[i] || {
            x: field.arenaX,
            y: field.arenaY,
            angle: 0,
          };
        p.x = pos.x;
        p.y = pos.y;
        p.vx = 0;
        p.vy = 0;
        p.angle = pos.angle;
        p.lives = rules.lives;
        p.alive = true;
        p.hitCooldown = 0;
        p.respawnTimer = 0;
        p.hitFlash = 0;
        p.damage = 0;
        p.damageCooldown = 0;
        p.boostHeld = false;
        p.boostChargeMs = 0;
        p.boostPower = 0;
        p.boostActiveMs = 0;
        p.knockbackMs = 0;
        p.burstT = 0;
      });
      state.roundActive = true;
      state.roundOver = false;
      state.roundWinnerId = -1;
      state.roundEndTimer = 0;
    }

    function restartMatch(): void {
      state.roundWins = state.players.map(() => 0);
      state.gameOver = false;
      state.gameWinnerId = -1;
      resetRound();
    }

    function resumeAsHost(): void {
      for (const p of state.players) {
        if (!p.alive && p.lives > 0 && p.respawnTimer <= 0) {
          p.respawnTimer = rules.respawnMs;
        }
      }
    }

    function getBoostPower(chargeMs: number): number {
      if (chargeMs <= rules.tapChargeMs) return 0;
      return Math.min(
        1,
        (chargeMs - rules.tapChargeMs) /
          (rules.maxChargeMs - rules.tapChargeMs),
      );
    }

    function doBoost(player: RumblePlayer, power = 0): boolean {
      if (player.hitCooldown > 0 || !player.alive) return false;
      player.hitCooldown = rules.boostCooldownMs;
      player.hitFlash = 140;
      player.boostPower = power;
      player.boostActiveMs = rules.boostActiveMs;
      if (player.id === state.localPlayerId) {
        playHitSound(4 + power * 6);
      }

      const ax = Math.cos(player.angle);
      const ay = Math.sin(player.angle);
      const impulse = rules.boostImpulse * (1 + power * rules.boostImpulseGain);
      player.vx += ax * impulse;
      player.vy += ay * impulse;
      return true;
    }

    function turnToward(
      player: RumblePlayer,
      targetAngle: number,
      dtMs: number,
    ): void {
      const diff = Math.atan2(
        Math.sin(targetAngle - player.angle),
        Math.cos(targetAngle - player.angle),
      );
      const power = isBoostActive(player) ? player.boostPower : 0;
      const maxTurn =
        rules.turnRate * (1 - power * rules.chargeTurnPenalty) * (dtMs / 1000);
      if (Math.abs(diff) <= maxTurn) {
        player.angle = targetAngle;
        return;
      }
      const next = player.angle + Math.sign(diff) * maxTurn;
      player.angle = Math.atan2(Math.sin(next), Math.cos(next));
    }

    function updateCPU(cpu: RumblePlayer, dtMs: number, frameStep: number): void {
      if (!cpu.alive || cpu.respawnTimer > 0) return;

      const profile = getCpuProfile(cpu);
      const distFromCenter = Math.hypot(
        cpu.x - field.arenaX,
        cpu.y - field.arenaY,
      );
      let tx: number;
      let ty: number;

      if (distFromCenter > field.arenaRadius * 0.72) {
        tx = field.arenaX;
        ty = field.arenaY;
      } else {
        let nearest: RumblePlayer | null = null;
        let nearDist = Infinity;
        for (const e of state.players) {
          if (e.id === cpu.id || !e.alive) continue;
          const d = Math.hypot(e.x - cpu.x, e.y - cpu.y);
          if (d < nearDist) {
            nearDist = d;
            nearest = e;
          }
        }

        if (nearest) {
          cpu.aiWanderTimer -= dtMs;
          if (cpu.aiWanderTimer <= 0) {
            cpu.aiWanderAngle = Math.random() * Math.PI * 2;
            cpu.aiWanderTimer =
              profile.wanderMinMs +
              Math.random() * (profile.wanderMaxMs - profile.wanderMinMs);
          }
          tx = nearest.x + Math.cos(cpu.aiWanderAngle) * 30;
          ty = nearest.y + Math.sin(cpu.aiWanderAngle) * 30;

          if (nearDist < profile.boostRange && cpu.hitCooldown <= 0) {
            doBoost(cpu);
          }
        } else {
          tx = field.arenaX;
          ty = field.arenaY;
        }
      }

      const dx = tx - cpu.x;
      const dy = ty - cpu.y;
      const d = Math.hypot(dx, dy);
      if (d > 1) {
        cpu.vx +=
          (dx / d) * rules.moveAccel * frameStep * 0.9 * profile.accelScale;
        cpu.vy +=
          (dy / d) * rules.moveAccel * frameStep * 0.9 * profile.accelScale;
        turnToward(cpu, Math.atan2(dy, dx), dtMs);
      }
    }

    function eliminate(p: RumblePlayer): void {
      p.burstX = p.x;
      p.burstY = p.y;
      p.burstT = 700;
      if (p.id === state.localPlayerId) {
        playEliminationSound();
      }
      p.alive = false;
      p.vx = 0;
      p.vy = 0;
      p.lives -= 1;
      if (p.lives > 0) {
        p.respawnTimer = p.isCPU
          ? getCpuProfile(p).respawnMs
          : rules.respawnMs;
      }
      checkRoundEnd();
    }

    function respawn(p: RumblePlayer): void {
      const a = Math.random() * Math.PI * 2;
      p.x = field.arenaX + Math.cos(a) * field.arenaRadius * 0.3;
      p.y = field.arenaY + Math.sin(a) * field.arenaRadius * 0.3;
      p.vx = 0;
      p.vy = 0;
      p.angle = Math.atan2(field.arenaY - p.y, field.arenaX - p.x);
      p.alive = true;
      p.hitFlash = 0;
      p.damage = 0;
      p.damageCooldown = 0;
      p.boostHeld = false;
      p.boostChargeMs = 0;
      p.boostPower = 0;
      p.boostActiveMs = 0;
      p.knockbackMs = 0;
    }

    function checkRoundEnd(): void {
      if (!state.roundActive || state.roundOver) return;

      const stillIn = state.players.filter((p) => p.alive || p.lives > 0);
      if (stillIn.length > 1) return;

      state.roundOver = true;
      state.roundActive = false;
      state.roundEndTimer = rules.roundEndMs;

      const winner = stillIn[0] ?? null;
      state.roundWinnerId = winner ? winner.id : -1;

      if (winner) {
        state.roundWins[winner.id] = (state.roundWins[winner.id] || 0) + 1;
        if (state.roundWins[winner.id] >= rules.roundsToWin) {
          state.gameOver = true;
          state.gameWinnerId = winner.id;
        }
      }
    }

    function applyDeadReckoningCorrections(): void {
      for (const p of state.players) {
        const corr = peerCorrections.get(p.id);
        if (!corr || (corr.x === 0 && corr.y === 0)) continue;
        const dx = corr.x * rules.correctionRate;
        const dy = corr.y * rules.correctionRate;
        p.x += dx;
        p.y += dy;
        corr.x -= dx;
        corr.y -= dy;
      }
    }

    function isBoostActive(player: RumblePlayer): boolean {
      return player.boostActiveMs > 0;
    }

    function facingDamageFactor(
      player: RumblePlayer,
      dx: number,
      dy: number,
    ): number {
      // dx/dy point from the player toward the opponent (unit length).
      const dot = Math.cos(player.angle) * dx + Math.sin(player.angle) * dy;
      return Math.min(
        1,
        Math.max(0, (rules.frontArcDot - dot) / (rules.frontArcDot + 1)),
      );
    }

    function applyCollisionDamage(
      p1: RumblePlayer,
      p2: RumblePlayer,
      nx: number,
      ny: number,
      impact: number,
      p1Boosting: boolean,
      p2Boosting: boolean,
    ): void {
      if (impact <= rules.damageSpeedThreshold) return;

      const base =
        (impact - rules.damageSpeedThreshold) * rules.damagePerSpeed;
      const p1Facing = facingDamageFactor(p1, nx, ny);
      const p2Facing = facingDamageFactor(p2, -nx, -ny);

      let p1Damage = base * p1Facing;
      let p2Damage = base * p2Facing;

      if (p1Boosting && !p2Boosting) {
        p2Damage +=
          rules.boostDamage *
          (1 + p1.boostPower * rules.boostDamageGain) *
          p2Facing;
      } else if (p2Boosting && !p1Boosting) {
        p1Damage +=
          rules.boostDamage *
          (1 + p2.boostPower * rules.boostDamageGain) *
          p1Facing;
      }

      if (p1Damage > 0 && p1.damageCooldown <= 0) {
        p1.damage = Math.min(rules.maxDamage, p1.damage + p1Damage);
        p1.damageCooldown = rules.damageIntervalMs;
      }
      if (p2Damage > 0 && p2.damageCooldown <= 0) {
        p2.damage = Math.min(rules.maxDamage, p2.damage + p2Damage);
        p2.damageCooldown = rules.damageIntervalMs;
      }
    }

    function resolvePlayerCollisions(): void {
      const pCount = state.players.length;
      const minDist = field.playerRadius * 2;
      const minDistSq = minDist * minDist;

      for (let i = 0; i < pCount; i++) {
        const p1 = state.players[i];
        if (!p1.alive) continue;

        for (let j = i + 1; j < pCount; j++) {
          const p2 = state.players[j];
          if (!p2.alive) continue;

          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDistSq && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const overlap = minDist - dist;

            // Normal collision vector
            const nx = dx / dist;
            const ny = dy / dist;

            // Separate overlapping players so they don't pass through
            p1.x -= nx * (overlap * 0.5);
            p1.y -= ny * (overlap * 0.5);
            p2.x += nx * (overlap * 0.5);
            p2.y += ny * (overlap * 0.5);

            // Relative velocity along collision normal
            const kx = p1.vx - p2.vx;
            const ky = p1.vy - p2.vy;
            const p = (2 * (nx * kx + ny * ky)) / 2; // Equal mass = 1

            // Apply push impulse based on velocity speed + elasticity bounce
            const elasticity = 1.25;
            p1.vx -= p * nx * elasticity;
            p1.vy -= p * ny * elasticity;
            p2.vx += p * nx * elasticity;
            p2.vy += p * ny * elasticity;

            p1.hitFlash = 120;
            p2.hitFlash = 120;

            const p1Boosting = isBoostActive(p1);
            const p2Boosting = isBoostActive(p2);
            const boostHit = p1Boosting !== p2Boosting;

            applyCollisionDamage(
              p1,
              p2,
              nx,
              ny,
              Math.abs(p),
              p1Boosting,
              p2Boosting,
            );

            if (boostHit) {
              const striker = p1Boosting ? p1 : p2;
              const victim = p1Boosting ? p2 : p1;
              const direction = p1Boosting ? 1 : -1;
              const knockbackTaken = victim.isCPU
                ? getCpuProfile(victim).knockbackTaken
                : 1;
              const damageScale = Math.min(
                rules.knockbackDamageCap,
                1 + victim.damage / rules.knockbackDamageScale,
              );
              const impulse =
                rules.knockbackImpulse *
                (1 + striker.boostPower * rules.knockbackGain) *
                direction *
                knockbackTaken *
                damageScale;
              victim.vx += nx * impulse;
              victim.vy += ny * impulse;
              victim.hitCooldown = rules.boostCooldownMs;
              victim.hitFlash = 140;
              victim.boostPower = 0;
              victim.knockbackMs = rules.knockbackMs;
            }

            const impact = Math.abs(p);
            if (
              impact > 1.5 &&
              (p1.id === state.localPlayerId ||
                p2.id === state.localPlayerId)
            ) {
              playHitSound(
                impact +
                  (boostHit
                    ? rules.knockbackImpulse *
                      (1 + (p1Boosting ? p1.boostPower : p2.boostPower))
                    : 0),
              );
            }

            // Spawn collision spark particles
            const midX = (p1.x + p2.x) * 0.5;
            const midY = (p1.y + p2.y) * 0.5;
            addSparks(midX, midY, 12, p1.color, p2.color);
          }
        }
      }
    }

    function step(
      dtMs: number,
      frameStep: number,
      inputs: Record<number, PlayerInput> = {},
    ): void {
      if (!state.roundActive) {
        if (state.roundOver && !state.gameOver) {
          state.roundEndTimer -= dtMs;
          if (state.authoritative && state.roundEndTimer <= 0) {
            resetRound();
          }
        }
        return;
      }

      if (!state.authoritative) {
        applyDeadReckoningCorrections();
      }

      for (const p of state.players) {
        if (p.hitCooldown > 0) p.hitCooldown -= dtMs;
        if (p.hitFlash > 0) p.hitFlash -= dtMs;
        if (p.damageCooldown > 0) p.damageCooldown -= dtMs;
        if (p.boostActiveMs > 0) p.boostActiveMs -= dtMs;
        if (p.knockbackMs > 0) p.knockbackMs -= dtMs;
        if (p.burstT > 0) p.burstT -= dtMs;

        if (!p.alive) {
          if (p.respawnTimer > 0) {
            p.respawnTimer -= dtMs;
            if (state.authoritative && p.respawnTimer <= 0 && p.lives > 0) {
              respawn(p);
            }
          }
          continue;
        }

        const input = inputs[p.id];
        if (input) {
          if (input.mx !== 0 || input.my !== 0) {
            const len = Math.hypot(input.mx, input.my);
            const control = p.knockbackMs > 0 ? rules.knockbackControl : 1;
            p.vx += (input.mx / len) * rules.moveAccel * frameStep * control;
            p.vy += (input.my / len) * rules.moveAccel * frameStep * control;
            turnToward(p, Math.atan2(input.my / len, input.mx / len), dtMs);
          }
          if (input.cancelBoost) {
            p.boostHeld = false;
            p.boostChargeMs = 0;
          } else if (input.hit) {
            doBoost(p);
          } else if (input.boost) {
            p.boostHeld = true;
            p.boostChargeMs = Math.min(
              rules.maxChargeMs,
              p.boostChargeMs + dtMs,
            );
          } else if (p.boostHeld) {
            p.boostHeld = false;
            doBoost(p, getBoostPower(p.boostChargeMs));
            p.boostChargeMs = 0;
          }
        } else if (p.isCPU && state.authoritative) {
          updateCPU(p, dtMs, frameStep);
        }

        const spd = Math.hypot(p.vx, p.vy);
        const boostActive = isBoostActive(p);
        const knockbackActive = p.knockbackMs > 0;
        const speedScale = p.isCPU ? getCpuProfile(p).speedScale : 1;
        const boostCap =
          rules.boostSpeed * (1 + p.boostPower * rules.boostSpeedGain);
        const damageScale = Math.min(
          rules.knockbackDamageCap,
          1 + p.damage / rules.knockbackDamageScale,
        );
        const knockbackCap = knockbackActive
          ? rules.knockbackSpeedCap * damageScale
          : 0;
        const currentCap = Math.max(
          (boostActive ? boostCap : rules.maxSpeed) * speedScale,
          knockbackCap,
        );
        if (spd > currentCap) {
          p.vx = (p.vx / spd) * currentCap;
          p.vy = (p.vy / spd) * currentCap;
        }

        p.x += p.vx * frameStep;
        p.y += p.vy * frameStep;

        const chargeFriction = boostActive
          ? p.boostPower * rules.chargeFrictionGain
          : 0;
        const fric = Math.pow(rules.friction + chargeFriction, frameStep);
        p.vx *= fric;
        p.vy *= fric;

        if (state.authoritative) {
          if (
            Math.hypot(p.x - field.arenaX, p.y - field.arenaY) >
            field.arenaRadius + field.playerRadius
          ) {
            eliminate(p);
          }
        }
      }

      // Authoritative collision resolution between player shapes
      if (state.authoritative) {
        resolvePlayerCollisions();
      }

      updateSparks(dtMs);
    }

    function serializeSnapshot(): Snapshot {
      return {
        players: state.players.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          sessionPlayerId: p.sessionPlayerId,
          x: p.x / field.width,
          y: p.y / field.height,
          vx: p.vx,
          vy: p.vy,
          angle: p.angle,
          lives: p.lives,
          alive: p.alive,
          respawnTimer: p.respawnTimer,
          cooldown: p.hitCooldown,
          flash: p.hitFlash,
          damage: p.damage,
          damageCooldown: p.damageCooldown,
          boostActive: p.boostActiveMs,
          knockback: p.knockbackMs,
          charge: p.boostChargeMs / rules.maxChargeMs,
          boost: p.boostPower,
        })),
        roundWins: [...state.roundWins],
        roundActive: state.roundActive,
        roundOver: state.roundOver,
        gameOver: state.gameOver,
        roundWinnerId: state.roundWinnerId,
        gameWinnerId: state.gameWinnerId,
        roundEndTimer: state.roundEndTimer,
      };
    }

    function applySnapshot(snapshot: Snapshot): void {
      if (!snapshot || !Array.isArray(snapshot.players)) return;

      // Sync roster dynamically if player count differs on peer
      if (snapshot.players.length !== state.players.length) {
        state.players = snapshot.players.map((sp) => {
          const existing = state.players.find((p) => p.id === sp.id);
          const p =
            existing ||
            makePlayer(
              sp.id,
              sp.name,
              sp.color,
              sp.id === state.localPlayerId,
              false,
              sp.sessionPlayerId,
            );
          p.name = sp.name;
          p.color = sp.color;
          return p;
        });
      }

      for (const sp of snapshot.players) {
        let p = state.players.find((item) => item.id === sp.id);
        if (!p) continue;

        const targetX = sp.x * field.width;
        const targetY = sp.y * field.height;

        p.vx = sp.vx;
        p.vy = sp.vy;
        p.angle = sp.angle;
        p.lives = sp.lives;
        p.respawnTimer =
          typeof sp.respawnTimer === 'number' ? sp.respawnTimer : 0;
        if (!sp.alive && sp.lives > 0 && p.respawnTimer <= 0) {
          p.respawnTimer = rules.respawnMs;
        }
        p.hitCooldown = sp.cooldown;
        p.damage = typeof sp.damage === 'number' ? sp.damage : p.damage;
        p.damageCooldown =
          typeof sp.damageCooldown === 'number'
            ? sp.damageCooldown
            : p.damageCooldown;
        p.boostActiveMs =
          typeof sp.boostActive === 'number' ? sp.boostActive : p.boostActiveMs;
        p.knockbackMs =
          typeof sp.knockback === 'number' ? sp.knockback : p.knockbackMs;
        p.boostChargeMs =
          typeof sp.charge === 'number' ? sp.charge * rules.maxChargeMs : 0;
        p.boostPower = typeof sp.boost === 'number' ? sp.boost : 0;

        if (
          typeof sp.flash === 'number' &&
          p.id === state.localPlayerId &&
          sp.flash > p.hitFlash + 25
        ) {
          playHitSound(Math.max(4, sp.flash / 12));
        }
        p.hitFlash = typeof sp.flash === 'number' ? sp.flash : p.hitFlash;

        if (p.alive && !sp.alive) {
          p.burstX = targetX;
          p.burstY = targetY;
          p.burstT = 700;
          if (p.id === state.localPlayerId) {
            playEliminationSound();
          }
        }
        p.alive = sp.alive;

        const dx = targetX - p.x;
        const dy = targetY - p.y;
        if (Math.hypot(dx, dy) > rules.snapDistance) {
          p.x = targetX;
          p.y = targetY;
          peerCorrections.set(p.id, { x: 0, y: 0 });
        } else {
          const curr = peerCorrections.get(p.id) || { x: 0, y: 0 };
          curr.x += dx;
          curr.y += dy;
          peerCorrections.set(p.id, curr);
        }
      }

      state.roundWins = [...snapshot.roundWins];
      state.roundActive = snapshot.roundActive;
      state.roundOver = snapshot.roundOver;
      state.gameOver = snapshot.gameOver;
      state.roundWinnerId = snapshot.roundWinnerId;
      state.gameWinnerId = snapshot.gameWinnerId;
      state.roundEndTimer = snapshot.roundEndTimer;
    }

    return {
      FIELD: field,
      state,
      sparks,
      initRoster,
      updateRosterPreservingState,
      resetRound,
      restartMatch,
      resumeAsHost,
      step,
      doBoost,
      serializeSnapshot,
      applySnapshot,
    };
  },
};
