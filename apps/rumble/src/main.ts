import { createMultiGamesSDK, type InitOptions, type SessionContext } from '@multigames/sdk';
import {
  FIELD,
  RumbleGame,
  type PlayerInput,
  type RosterConfig,
  type Snapshot,
} from './game';
import { RumbleRenderer } from './renderer';
import './style.css';

type PlayerInputPacket = {
  type: 'PLAYER_INPUT';
  playerId?: number;
  mx: number;
  my: number;
  boost?: boolean;
  hit?: boolean;
  cancelBoost?: boolean;
};

type SyncStatePacket = {
  type: 'SYNC_STATE';
  hostId?: string;
  seq?: number;
  state: Snapshot;
};

type RumblePacket = PlayerInputPacket | SyncStatePacket;

const SNAPSHOT_INTERVAL_MS = 1000 / 30; // ~30 FPS broadcast
const REF_MS = 1000 / 60;
const MAX_DT_MS = 50;

const JOYSTICK_MAX_RADIUS = 42; // px of stick travel for full deflection
const JOYSTICK_DEADZONE = 10; // px of slack around the stick center

type TouchInput = {
  mx: number;
  my: number;
  boost: boolean;
  takeCancel: () => boolean;
  reset: () => void;
};

/*
 * Touch controls feed the same PlayerInput fields as the keyboard. game.ts
 * normalizes (mx, my), so the stick only needs to report direction — magnitude
 * is used for the thumb graphic and deadzone, then scaled back to a unit vector.
 */
function createTouchInput(
  root: HTMLElement,
  stick: HTMLElement,
  thumb: HTMLElement,
  boostButton: HTMLButtonElement,
): TouchInput {
  const input: TouchInput = {
    mx: 0,
    my: 0,
    boost: false,
    takeCancel: () => false,
    reset: () => {},
  };

  let stickPointerId: number | null = null;
  let boostPointerId: number | null = null;
  let originX = 0;
  let originY = 0;
  let cancelled = false;

  function moveThumb(dx: number, dy: number): void {
    thumb.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  function resetStick(): void {
    stickPointerId = null;
    input.mx = 0;
    input.my = 0;
    moveThumb(0, 0);
  }

  function updateStick(clientX: number, clientY: number): void {
    let dx = clientX - originX;
    let dy = clientY - originY;
    const distance = Math.hypot(dx, dy);
    if (distance <= JOYSTICK_DEADZONE) {
      input.mx = 0;
      input.my = 0;
      moveThumb(dx, dy);
      return;
    }
    const scale = Math.min(distance, JOYSTICK_MAX_RADIUS) / distance;
    dx *= scale;
    dy *= scale;
    input.mx = dx / JOYSTICK_MAX_RADIUS;
    input.my = dy / JOYSTICK_MAX_RADIUS;
    moveThumb(dx, dy);
  }

  function endStick(e: PointerEvent): void {
    if (e.pointerId === stickPointerId) {
      resetStick();
    }
  }

  function endBoost(e: PointerEvent): void {
    if (e.pointerId !== boostPointerId) {
      return;
    }
    boostPointerId = null;
    input.boost = false;
    boostButton.classList.remove('charging');
  }

  stick.addEventListener('pointerdown', (e) => {
    if (stickPointerId !== null) {
      return;
    }
    stickPointerId = e.pointerId;
    const rect = stick.getBoundingClientRect();
    originX = rect.left + rect.width / 2;
    originY = rect.top + rect.height / 2;
    stick.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
    e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPointerId) {
      return;
    }
    updateStick(e.clientX, e.clientY);
    e.preventDefault();
  });
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);
  stick.addEventListener('lostpointercapture', endStick);

  boostButton.addEventListener('pointerdown', (e) => {
    if (boostPointerId !== null) {
      return;
    }
    boostPointerId = e.pointerId;
    boostButton.setPointerCapture(e.pointerId);
    input.boost = true;
    boostButton.classList.add('charging');
    e.preventDefault();
  });
  boostButton.addEventListener('pointerup', endBoost);
  boostButton.addEventListener('pointercancel', endBoost);
  boostButton.addEventListener('lostpointercapture', endBoost);

  input.takeCancel = () => {
    const value = cancelled;
    cancelled = false;
    return value;
  };
  input.reset = () => {
    resetStick();
    boostPointerId = null;
    input.boost = false;
    boostButton.classList.remove('charging');
    cancelled = true;
  };

  root.classList.add('active');
  return input;
}

/*
 * main.ts owns SDK networking lifecycle, wire protocol, and frame loop.
 * Game rules and physics live in game.ts. Drawing lives in renderer.ts.
 */
async function startRumble(): Promise<void> {
  const canvas = document.getElementById('gameCanvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Game canvas #gameCanvas was not found');
  }
  const game = RumbleGame.create();
  const renderer = RumbleRenderer.create(canvas, FIELD);

  // ───────────────────────────────────────────────────────────────────────────
  // SDK & Session Init
  // ───────────────────────────────────────────────────────────────────────────
  const sdk = createMultiGamesSDK();

  let isEmbedded = false;
  try {
    isEmbedded = window.parent !== window;
  } catch {}

  const params = new URL(window.location.href).searchParams;
  const isSoloParam = params.has('solo');
  let urlRoomCode = params.get('room');
  if (!isEmbedded && !isSoloParam && !urlRoomCode) {
    urlRoomCode = String(Math.floor(100000 + Math.random() * 900000));
    const newUrl = new URL(window.location.href);
    newUrl.searchParams.set('room', urlRoomCode);
    try {
      window.history.replaceState(null, '', newUrl.toString());
    } catch {}
  }

  let session: SessionContext | null = null;
  let isMultiplayer = false;
  let isHost = true;
  let localPlayerId = 0;
  let connectionLost = false;

  // Network telemetry & sequence metrics
  let packetSeq = 0;
  let lastAppliedSeq = 0;
  let sinceLastSnapshot = 0;
  let receivedState = false;
  let lastAuthPacketTime = performance.now();
  let droppedPackets = 0;
  let showDebug = false;
  let migrationsCount = 0;
  let currentHostId: string | null = null;
  let migrationStartedAt: number | null = null;
  let migrationLatencyMs: number | null = null;
  let awaitingNewHostPacket = false;
  let sessionTerminated = false;
  let returningToLobby = false;

  // Remote inputs buffer (for Host to consume): senderId -> input
  const remoteInputs: Record<number, PlayerInput> = {};

  try {
    const initOptions: InitOptions = {
      maxPlayers: 4,
      logLevel: 'LOG',
    };
    if (!isEmbedded) {
      if (isSoloParam) initOptions.mode = 'SINGLEPLAYER';
      if (urlRoomCode) initOptions.roomCode = urlRoomCode;
    }
    session = await sdk.init(initOptions);
    isMultiplayer = session.mode === 'MULTIPLAYER';
    isHost = session.isHost;
    if (isMultiplayer) {
      currentHostId = sdk.getContext().lobby?.hostId || null;
    }

    sdk.onDisconnected(() => {
      connectionLost = true;
    });
    sdk.onReconnected(() => {
      connectionLost = false;
    });
  } catch (err) {
    console.error('[Rumble] SDK init error:', err);
  }

  // Configure player roster dynamically up to 4 players
  function configureRoster(syncMode: 'init' | 'update' = 'init'): void {
    if (!isMultiplayer || !session) {
      // Single player: 1 local human, 3 CPU bots
      game.initRoster([
        {
          id: 0,
          name: session?.localPlayer?.name || 'Player',
          isHuman: true,
          isCPU: false,
        },
        { id: 1, name: 'Bot A', isHuman: false, isCPU: true, difficulty: 'easy' },
        { id: 2, name: 'Bot B', isHuman: false, isCPU: true, difficulty: 'easy' },
        { id: 3, name: 'Bot C', isHuman: false, isCPU: true, difficulty: 'medium' },
      ]);
      game.state.authoritative = true;
      localPlayerId = 0;
      return;
    }

    // Fetch fresh session context directly from SDK
    const currentContext = sdk.getContext();
    session.isHost = currentContext.isHost;
    session.players = currentContext.players;
    session.lobby = currentContext.lobby;
    isHost = currentContext.isHost;

    const lobbyPlayers = (
      currentContext.lobby?.players ||
      currentContext.players || [currentContext.localPlayer]
    ).slice(0, 4);

    const roster: RosterConfig[] = lobbyPlayers.map((p, index) => ({
      id: index,
      name: p.name,
      isHuman: p.id === currentContext.localPlayer.id,
      isCPU: false,
      sessionPlayerId: p.id,
    }));

    localPlayerId = roster.findIndex((p) => p.isHuman);
    if (localPlayerId === -1) localPlayerId = 0;

    if (syncMode === 'init') {
      game.initRoster(roster);
    } else {
      game.updateRosterPreservingState(roster);
    }

    game.state.authoritative = isHost;
    game.state.localPlayerId = localPlayerId;
  }

  configureRoster('init');

  // ───────────────────────────────────────────────────────────────────────────
  // Wire Messaging (4-Player Star-Mesh Protocol)
  // ───────────────────────────────────────────────────────────────────────────
  if (isMultiplayer) {
    // High-frequency packets (unreliable UDP channel)
    sdk.onPacket<RumblePacket>((packet, senderId) => {
      if (!packet || typeof packet !== 'object') return;

      if (isHost && packet.type === 'PLAYER_INPUT') {
        // Host receives peer inputs by playerId or sender session id
        const peer = game.state.players.find(
          (p) =>
            p.id === packet.playerId ||
            (p.sessionPlayerId && p.sessionPlayerId === senderId),
        );
        if (peer) {
          remoteInputs[peer.id] = {
            mx: packet.mx,
            my: packet.my,
            boost: packet.boost || packet.hit,
            cancelBoost: Boolean(packet.cancelBoost),
          };
        }
      } else if (!isHost && packet.type === 'SYNC_STATE') {
        // Peer receives host state. Ignore late packets from a previous host.
        if (currentHostId && packet.hostId !== currentHostId) return;
        if (typeof packet.seq === 'number') {
          if (lastAppliedSeq > 0 && packet.seq > lastAppliedSeq + 1) {
            droppedPackets += packet.seq - lastAppliedSeq - 1;
          }
          if (packet.seq <= lastAppliedSeq) return;
          lastAppliedSeq = packet.seq;
        }
        receivedState = true;
        lastAuthPacketTime = performance.now();
        if (awaitingNewHostPacket) {
          migrationLatencyMs = Math.round(
            performance.now() - (migrationStartedAt ?? lastAuthPacketTime),
          );
          awaitingNewHostPacket = false;
          console.log('[Rumble] Migration latency (ms):', migrationLatencyMs);
        }
        game.applySnapshot(packet.state);
      }
    });

    // Reliable event channels
    sdk.onEvent('RESTART_MATCH', () => {
      game.restartMatch();
    });

    sdk.onEvent('RESET_ROUND', () => {
      game.resetRound();
    });

    sdk.onPlayerJoined((player) => {
      console.log('[Rumble] Player joined session:', player.name);
      configureRoster('update');
      if (isHost) {
        sinceLastSnapshot = SNAPSHOT_INTERVAL_MS;
      }
    });

    sdk.onPlayerLeft((event) => {
      console.log(
        '[Rumble] Player left session:',
        event.playerId,
        event.reason,
      );
      const p = game.state.players.find(
        (item) => item.sessionPlayerId === event.playerId,
      );
      if (p) {
        p.alive = false;
        p.lives = 0;
        p.hasLeft = true;
        p.name += ' (Left)';
      }
      configureRoster('update');
    });

    sdk.onLobbyUpdated((lobby) => {
      const context = sdk.getContext();
      const newHostId = lobby?.hostId || context.lobby?.hostId || null;
      if (newHostId !== currentHostId || context.isHost !== isHost) {
        const oldHostId = currentHostId;
        currentHostId = newHostId;
        isHost = context.isHost;
        game.state.authoritative = isHost;
        migrationsCount++;
        migrationStartedAt = lastAuthPacketTime;
        migrationLatencyMs = null;
        awaitingNewHostPacket = !isHost;
        packetSeq = 0;
        lastAppliedSeq = 0;
        for (const key of Object.keys(remoteInputs)) {
          delete remoteInputs[Number(key)];
        }
        if (isHost) {
          game.resumeAsHost();
          sinceLastSnapshot = SNAPSHOT_INTERVAL_MS;
        }
        console.log('[Rumble] Host migration', {
          oldHostId,
          newHostId,
          localRole: isHost ? 'HOST' : 'PEER',
        });
      }
      configureRoster('update');
    });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Input Handling
  // ───────────────────────────────────────────────────────────────────────────
  const keys: Record<string, boolean> = {};
  let boostCancelled = false;

  const touchRoot = document.getElementById('touchControls');
  const touchStick = document.getElementById('joystick');
  const touchThumb = document.getElementById('joystickThumb');
  const touchBoostButton = document.getElementById('boostButton');
  const lobbyButton = document.getElementById('lobbyButton');
  const reportsTouch =
    navigator.maxTouchPoints > 0 ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches);

  let touchInput: TouchInput | null = null;
  if (
    reportsTouch &&
    touchRoot instanceof HTMLElement &&
    touchStick instanceof HTMLElement &&
    touchThumb instanceof HTMLElement &&
    touchBoostButton instanceof HTMLButtonElement
  ) {
    touchInput = createTouchInput(
      touchRoot,
      touchStick,
      touchThumb,
      touchBoostButton,
    );
  }

  if (lobbyButton instanceof HTMLButtonElement) {
    lobbyButton.addEventListener('click', () => {
      if (returningToLobby) return;
      returningToLobby = true;
      sessionTerminated = true;
      lobbyButton.disabled = true;
      lobbyButton.textContent = 'Exiting…';
      touchInput?.reset();
      sdk.returnToLobby();
    });
  }

  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space') {
      e.preventDefault();
    }
    if (e.code === 'KeyI') {
      showDebug = !showDebug;
    }
    if (e.code === 'KeyR') {
      handleRestartRequest();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  window.addEventListener('blur', () => {
    for (const key of Object.keys(keys)) {
      keys[key] = false;
    }
    boostCancelled = true;
    touchInput?.reset();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      touchInput?.reset();
    }
  });

  canvas.addEventListener('click', (e) => {
    if (showDebug && isMultiplayer && isHost) {
      const bounds = canvas.getBoundingClientRect();
      const x = e.clientX - bounds.left;
      const y = e.clientY - bounds.top;
      const button = renderer.getSimulateDropButtonRect();
      if (
        x >= button.x &&
        x <= button.x + button.width &&
        y >= button.y &&
        y <= button.y + button.height
      ) {
        console.log('[Rumble] Simulating host drop');
        sessionTerminated = true;
        connectionLost = true;
        sdk.disconnect();
        return;
      }
    }
    if (game.state.roundOver || game.state.gameOver) {
      handleRestartRequest();
    }
  });

  function handleRestartRequest(): void {
    if (isMultiplayer && !isHost) return; // Only host restarts multiplayer match

    if (game.state.gameOver) {
      game.restartMatch();
      if (isMultiplayer && !sessionTerminated) {
        sdk.sendEvent('RESTART_MATCH', {});
      }
    } else if (game.state.roundOver) {
      game.resetRound();
      if (isMultiplayer && !sessionTerminated) {
        sdk.sendEvent('RESET_ROUND', {});
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Main Game & Network Loop
  // ───────────────────────────────────────────────────────────────────────────
  let lastTime: number | null = null;

  function loop(timestamp: number): void {
    if (returningToLobby) return;
    if (typeof timestamp !== 'number') timestamp = performance.now();
    if (lastTime === null) lastTime = timestamp;

    const dtMs = Math.min(timestamp - lastTime, MAX_DT_MS);
    const frameStep = dtMs / REF_MS;
    lastTime = timestamp;

    // Local player input
    let mx = 0;
    let my = 0;
    if (keys['KeyW'] || keys['ArrowUp']) my -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) my += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
    // Touch input takes over movement whenever the stick is deflected.
    if (touchInput && (touchInput.mx !== 0 || touchInput.my !== 0)) {
      mx = touchInput.mx;
      my = touchInput.my;
    }

    const touchBoost = touchInput?.boost === true;
    const touchCancel = touchInput ? touchInput.takeCancel() : false;
    const localInput: PlayerInput = {
      mx,
      my,
      boost: Boolean(keys['Space']) || touchBoost,
      cancelBoost: boostCancelled || touchCancel,
    };
    boostCancelled = false;

    if (isMultiplayer && !isHost && !sessionTerminated) {
      // Send inputs to host
      sdk.sendPacket({
        type: 'PLAYER_INPUT',
        playerId: localPlayerId,
        mx: localInput.mx,
        my: localInput.my,
        boost: localInput.boost,
        cancelBoost: localInput.cancelBoost,
      });
    }

    // Gather all inputs for simulation
    const currentInputs: Record<number, PlayerInput> = {
      ...remoteInputs,
      [localPlayerId]: localInput,
    };

    // Advance simulation
    game.step(dtMs, frameStep, currentInputs);

    // Host state broadcast
    if (isMultiplayer && isHost && !sessionTerminated) {
      sinceLastSnapshot += dtMs;
      if (sinceLastSnapshot >= SNAPSHOT_INTERVAL_MS) {
        sinceLastSnapshot = 0;
        packetSeq += 1;
        sdk.sendPacket({
          type: 'SYNC_STATE',
          hostId: currentHostId,
          seq: packetSeq,
          state: game.serializeSnapshot(),
        });
      }
    }

    // Calculate telemetry metrics
    const now = performance.now();
    const authStateAgeMs = isHost ? 0 : Math.round(now - lastAuthPacketTime);
    const peerCount = isMultiplayer
      ? Math.max(0, (session?.players?.length || 1) - 1)
      : 0;

    const lobbyRect =
      lobbyButton instanceof HTMLElement
        ? lobbyButton.getBoundingClientRect()
        : null;

    const telemetry = {
      role: isMultiplayer ? (isHost ? 'HOST' : 'PEER') : 'OFFLINE',
      roomCode: session?.roomCode || 'SOLO',
      peerCount,
      packetSeqOut: packetSeq,
      packetSeqIn: lastAppliedSeq,
      droppedPackets,
      authStateAgeMs,
      migrationsCount,
      migrationLatencyMs,
      hostId: currentHostId,
    };

    // Render frame with debug telemetry
    renderer.draw(game.state, {
      connectionLost,
      waitingForHost: isMultiplayer && !isHost && !receivedState,
      showDebug,
      touchControls: touchInput !== null,
      hudLeft: lobbyRect?.left,
      hudTop: lobbyRect ? lobbyRect.bottom + 30 : undefined,
      telemetry,
      sparks: game.sparks,
    });

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
}

startRumble().catch((error: unknown) => {
  console.error('[Rumble] Failed to start:', error);
});
