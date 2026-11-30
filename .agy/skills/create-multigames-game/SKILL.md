---
name: create-multigames-game
description: Scaffold and ship a multiplayer HTML5 game for the MultiGames platform using @multigames/sdk — host-authoritative physics, migration-safe SYNC_STATE, dead reckoning, debug overlay, audio, and checks for 1v1, coop, 2v2, 3v3 and up to 6 players.
---

# Create a MultiGames game

Use this when creating or upgrading a browser game under `libs/games/<slug>/` that runs inside the platform iframe and uses `@multigames/sdk`.

## Non-negotiable rules

1. **Pin the SDK exactly.** The UMD script tag must name an exact version, never `latest`:
   ```html
   <script src="https://unpkg.com/@multigames/sdk@0.0.2/dist/index.umd.js"></script>
   ```
   Today's version is `0.0.2`. Change it only when deliberately upgrading, and update every game and the SDK docs together.
2. **One self-contained game folder:** `libs/games/<slug>/index.html`, `game.js`, `renderer.js`. No build step, no external assets required.
3. **Ownership split**
   - `index.html` — SDK lifecycle, wire protocol, input listeners, frame loop, telemetry.
   - `game.js` — rules, physics, AI, audio, snapshot serialization, state repair. Exports `FIELD`.
   - `renderer.js` — canvas drawing, viewport fit, HUD, overlays, click hit-regions. Imports `FIELD` from `game.js`.
   - Dependency direction is **renderer → game**, never game → renderer.
4. **The SDK is transport only.** It owns signaling, roster, host promotion, WebRTC star topology, EVENT (reliable) and PACKET (unreliable) channels, and disconnect/reconnect callbacks. It does **not** own game state. Never try to push game state into the SDK.
5. No raw WebSocket / RTCPeerConnection usage in game code. Use `sdk.sendPacket`, `sdk.onPacket`, `sdk.sendEvent`, `sdk.onEvent` only.

---

## SDK API quick reference (v0.0.2)

```ts
const sdk = window.MultiGamesSDK.createMultiGamesSDK();

await sdk.init({
  mode: 'MULTIPLAYER' | 'SINGLEPLAYER',
  roomCode?: string,
  maxPlayers?: number,
  logLevel?: string,
});
sdk.getContext();       // { mode, roomCode, isHost, localPlayer, players, lobby }

sdk.sendPacket(data);   // unreliable, unordered, no retransmit
sdk.onPacket((data, senderId) => {});
sdk.sendEvent(name, data, targetPlayerId?); // reliable, ordered
sdk.onEvent(name, (data, senderId) => {});

sdk.onPlayerJoined((player) => {});
sdk.onPlayerLeft(({ playerId, reason }) => {});
sdk.onLobbyUpdated((lobby) => {}); // role flips + HOST_PROMOTED arrive here
sdk.onDisconnected((reason) => {});
sdk.onReconnected(() => {});
sdk.disconnect();       // full teardown: context is nulled afterwards
```

`onLobbyUpdated` fires on every applied `ROOM_STATE`, on `PEER_JOINED` / `PEER_LEFT` (when they carry a lobby), and on `HOST_PROMOTED`. It fires **after** the player-joined/left callbacks. There is no dedicated `onHostPromoted` callback.

`Player` has no team field. Derive team identity from a deterministic game config over lobby order (as in the scaffold's `TEAMS`), or carry it in a reliable EVENT. The signaling server accepts any numeric `maxPlayers` — there is no SDK-enforced cap, so pick the cap that fits your mode (2, 4, 6, …).

---

## Authority model

| Data | Channel | Owner | Why |
|---|---|---|---|
| Player input `{ mx, my, hit }` | `PACKET` | each peer → host | 60 fps, latest wins, loss is fine |
| Authoritative snapshot `SYNC` | `PACKET` | host → all | ~30 fps, newer supersedes older |
| Hit / push resolved | `EVENT` | host → all | discrete, must arrive exactly once |
| Elimination, round start/reset, score | `EVENT` | host → all | ordered, reliable |
| Lobby / roster / host identity | signaling | server | SDK handles it entirely |

Rules:
- Only the host (or a solo game) runs physics. Peers send input and render state.
- The host consumes `remoteInputs` keyed by game player id, matched by `packet.playerId` **or** `sessionPlayerId === senderId`.
- Every snapshot must contain **all** state needed to keep playing after migration: `alive`, `lives`, `respawnTimer`, `cooldown`, `flash`, positions, velocities, round/game flags, scores, host id at the packet level.
- Peers dead-reckon between snapshots and apply accumulated corrections gradually; snap when the error exceeds a threshold.

### Dead-reckoning pattern (`game.js`)

```js
const corrections = new Map(); // MUST be declared

function applySnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.players)) return;
  for (const sp of snapshot.players) {
    const p = state.players.find((item) => item.id === sp.id);
    if (!p) continue;
    const dx = sp.x * FIELD.width - p.x;
    const dy = sp.y * FIELD.height - p.y;
    p.vx = sp.vx;
    p.vy = sp.vy;
    p.hitCooldown = sp.cooldown;
    p.hitFlash = sp.flash ?? p.hitFlash;
    p.respawnTimer = typeof sp.respawnTimer === 'number' ? sp.respawnTimer : 0;
    if (Math.hypot(dx, dy) > rules.snapDistance) {
      p.x = sp.x * FIELD.width;
      p.y = sp.y * FIELD.height;
      corrections.set(p.id, { x: 0, y: 0 });
    } else {
      const c = corrections.get(p.id) ?? { x: 0, y: 0 };
      c.x += dx;
      c.y += dy;
      corrections.set(p.id, c);
    }
    p.alive = sp.alive;
    p.lives = sp.lives;
  }
}

function applyCorrections() {
  for (const p of state.players) {
    const c = corrections.get(p.id);
    if (!c) continue;
    const dx = c.x * rules.correctionRate;
    const dy = c.y * rules.correctionRate;
    p.x += dx;
    p.y += dy;
    c.x -= dx;
    c.y -= dy;
  }
}
```

Call `applyCorrections()` once per frame **before** simulation when `!state.authoritative`.

---

## Scaffold template (`index.html`)

Copy this, then fill in your own `game.js` / `renderer.js`. The netcode skeleton is already migration-safe.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My Game</title>
    <style>
      html, body { margin: 0; height: 100%; overflow: hidden; background: #060610; }
      canvas { display: block; width: 100vw; height: 100vh; touch-action: none; }
    </style>
  </head>
  <body>
    <canvas id="game"></canvas>
    <script src="https://unpkg.com/@multigames/sdk@0.0.2/dist/index.umd.js"></script>
    <script type="module">
      import { Game } from './game.js';
      import { Renderer } from './renderer.js';

      const SNAPSHOT_MS = 1000 / 30;
      const REF_MS = 1000 / 60;
      const MAX_DT = 50;

      window.onload = async () => {
        const canvas = document.getElementById('game');
        const game = Game.create();
        const renderer = Renderer.create(canvas);
        const sdk = window.MultiGamesSDK.createMultiGamesSDK();

        const params = new URL(location.href).searchParams;
        const solo = params.has('solo');
        const room = params.get('room');
        // Set this to your game's cap: 2 for 1v1, 4 for 2v2, 6 for 3v3/FFA.
        const GAME_MAX_PLAYERS = 4;
        const requested = Number(params.get('players'));
        const maxPlayers =
          Number.isFinite(requested) && requested > 1
            ? Math.min(GAME_MAX_PLAYERS, Math.floor(requested))
            : GAME_MAX_PLAYERS;
        // Team layout by slot: 1v1 [0,1], 2v2 [0,0,1,1], 3v3 [0,0,0,1,1,1],
        // coop all 0, free-for-all [0,1,2,3,4,5].
        const TEAMS = [0, 1, 2, 3, 4, 5];

        let session = null;
        let isHost = true;
        let localId = 0;
        let hostId = null;
        let seq = 0;
        let lastSeq = 0;
        let sinceSnapshot = 0;
        let lastAuthAt = performance.now();
        let dropped = 0;
        let receivedState = false;
        let showDebug = false;
        let migrations = 0;
        let migrationStart = null;
        let migrationLatency = null;
        let awaitingNewHost = false;
        let terminated = false;
        const remoteInputs = {};

        try {
          session = await sdk.init({
            mode: solo ? 'SINGLEPLAYER' : 'MULTIPLAYER',
            ...(room ? { roomCode: room } : {}),
            maxPlayers,
            logLevel: 'LOG',
          });
          isHost = session.isHost;
          if (session.mode === 'MULTIPLAYER') {
            hostId = sdk.getContext().lobby?.hostId || null;
          }
        } catch (error) {
          console.error('[Game] SDK init failed', error);
        }

        function configureRoster() {
          const ctx = sdk.getContext();
          const list = (ctx.lobby?.players || ctx.players || [ctx.localPlayer]).slice(0, maxPlayers);
          const roster = list.map((p, index) => ({
            id: index,
            sessionPlayerId: p.id,
            name: p.name,
            teamId: TEAMS[index % TEAMS.length],
            isHuman: p.id === ctx.localPlayer.id,
            isCPU: false,
          }));
          localId = Math.max(0, roster.findIndex((p) => p.isHuman));
          isHost = ctx.isHost;
          game.state.authoritative = isHost;
          game.state.localPlayerId = localId;
          game.setRoster(roster);
        }

        configureRoster();

        sdk.onPacket((packet, senderId) => {
          if (!packet || typeof packet !== 'object') return;
          if (isHost && packet.type === 'INPUT') {
            const peer = game.state.players.find(
              (p) => p.id === packet.playerId || p.sessionPlayerId === senderId
            );
            if (peer) {
              remoteInputs[peer.id] = {
                mx: packet.mx,
                my: packet.my,
                hit: packet.hit,
              };
            }
          } else if (!isHost && packet.type === 'SYNC') {
            if (hostId && packet.hostId !== hostId) return; // stale-host packet
            if (typeof packet.seq === 'number') {
              if (lastSeq > 0 && packet.seq > lastSeq + 1) {
                dropped += packet.seq - lastSeq - 1;
              }
              if (packet.seq <= lastSeq) return;
              lastSeq = packet.seq;
            }
            receivedState = true;
            if (awaitingNewHost) {
              migrationLatency = Math.round(
                performance.now() - (migrationStart ?? lastAuthAt)
              );
              awaitingNewHost = false;
            }
            lastAuthAt = performance.now();
            game.applySnapshot(packet.state);
          }
        });

        sdk.onEvent('RESET', () => game.reset());

        sdk.onPlayerJoined(() => configureRoster());
        sdk.onPlayerLeft((event) => {
          game.markLeft(event.playerId);
          configureRoster();
        });

        sdk.onLobbyUpdated((lobby) => {
          const ctx = sdk.getContext();
          const nextHost = lobby?.hostId || ctx.lobby?.hostId || null;
          if (nextHost !== hostId || ctx.isHost !== isHost) {
            const oldHost = hostId;
            hostId = nextHost;
            isHost = ctx.isHost;
            game.state.authoritative = isHost;
            migrations++;
            migrationStart = lastAuthAt;
            migrationLatency = null;
            awaitingNewHost = !isHost;
            seq = 0;
            lastSeq = 0;
            for (const key of Object.keys(remoteInputs)) delete remoteInputs[key];
            if (isHost) game.resumeAsHost();
            console.log('[Game] host migration', { oldHost, nextHost, role: isHost ? 'HOST' : 'PEER' });
          }
          configureRoster();
        });

        sdk.onDisconnected(() => { /* show connection overlay */ });
        sdk.onReconnected(() => { /* clear connection overlay */ });

        const keys = {};
        let hitQueued = false;
        window.addEventListener('keydown', (e) => {
          keys[e.code] = true;
          if (e.code === 'Space') hitQueued = true;
          if (e.code === 'KeyI') showDebug = !showDebug;
        });
        window.addEventListener('keyup', (e) => { keys[e.code] = false; });

        let last = null;
        function frame(now) {
          const dt = Math.min(now - (last ?? now), MAX_DT);
          const frames = dt / REF_MS;
          last = now;

          let mx = 0;
          let my = 0;
          if (keys['KeyW']) my -= 1;
          if (keys['KeyS']) my += 1;
          if (keys['KeyA']) mx -= 1;
          if (keys['KeyD']) mx += 1;
          const localInput = { mx, my, hit: hitQueued };
          hitQueued = false;

          if (session && !isHost && !terminated) {
            sdk.sendPacket({ type: 'INPUT', playerId: localId, ...localInput });
          }
          game.step(dt, frames, { ...remoteInputs, [localId]: localInput });

          if (session && isHost && !terminated) {
            sinceSnapshot += dt;
            if (sinceSnapshot >= SNAPSHOT_MS) {
              sinceSnapshot = 0;
              seq += 1;
              sdk.sendPacket({
                type: 'SYNC',
                hostId,
                seq,
                state: game.serializeSnapshot(),
              });
            }
          }

          renderer.draw(game.state, {
            showDebug,
            waitingForHost: session && !isHost && !receivedState,
            telemetry: {
              role: session ? (isHost ? 'HOST' : 'PEER') : 'OFFLINE',
              roomCode: session?.roomCode || 'SOLO',
              peers: Math.max(0, (session?.players?.length || 1) - 1),
              seqOut: seq,
              seqIn: lastSeq,
              dropped,
              stateAge: isHost ? 0 : Math.round(performance.now() - lastAuthAt),
              migrations,
              hostId,
              migrationLatency,
            },
          });
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      };
    </script>
  </body>
</html>
```

### `game.js` API contract used by the scaffold

```js
Game.create() -> {
  state, rules,
  setRoster(roster),        // add/remove players, preserving surviving state
  markLeft(sessionPlayerId),// flag a player as departed (alive = false, lives = 0)
  resumeAsHost(),           // repair dead players with no respawn timer
  reset(),
  step(dtMs, frames, inputs),
  serializeSnapshot(),
  applySnapshot(snapshot),
}
```

---

## Host migration checklist

The SDK already handles host detection, `HOST_PROMOTED`, the role flip, WebRTC star rebuild, and `onDisconnected` / `onReconnected`. Your game must handle:

- [ ] Track `hostId` from `getContext().lobby?.hostId`; detect changes in `onLobbyUpdated` (compare host id **and** `isHost`).
- [ ] Log old → new host id and increment a migration counter.
- [ ] Reset `seq` / `lastSeq` on migration and tag every `SYNC` with `hostId`; ignore packets from a previous host.
- [ ] Clear buffered `remoteInputs` so the new host doesn't act on stale peer input.
- [ ] Call `resumeAsHost()` to repair any dead player with `lives > 0` but a non-positive respawn timer — otherwise they never respawn and never render.
- [ ] Revive returning players: flag them on `onPlayerLeft`, clear the flag in `setRoster()` and restore `alive`, `lives`, timers and spawn position.
- [ ] Continue simulating from the last received snapshot. **Do not restart the round or reinitialize the roster.**
- [ ] Measure migration latency: last accepted authoritative packet → first `SYNC` from the new host.
- [ ] Never call `sdk.disconnect()` except from a deliberate "Simulate Host Drop" button. It nulls the SDK context, so stop all further `sendPacket` / `sendEvent` calls after it.

---

## Debug overlay pattern

Toggle with `I`. Show at minimum:

- Role (`HOST` / `PEER` / `OFFLINE`), room code, player count.
- Packet seq out/in and dropped/gap count.
- Authoritative state age in ms — green under 150, yellow under 500, red above 500.
- Host migration count, short host id, and migration latency.
- Optional host-only "Simulate Host Drop" button (canvas rect + click hit-test).

Keep the overlay outside the arena and the player roster in a side gutter so neither overlaps the playfield.

---

## Player-count & team-mode checklist

- [ ] `maxPlayers` comes from game config, not a hardcoded constant: 2 for 1v1, 4 for 2v2/4-player FFA, 6 for 3v3/6-player FFA. Coop uses the same cap with all players on one team.
- [ ] Distinct color slots and nameplates for **every** supported slot (up to `maxPlayers`), mapped deterministically from lobby order.
- [ ] Team assignment is derived from config (`TEAMS` in the scaffold) and survives joins/leaves; scores and wins are tracked per team where the mode requires it.
- [ ] Singleplayer / `?solo`: local human plus CPU bots fills the roster; no SDK traffic, graceful offline fallback.
- [ ] 1v1: both slots render, hit/elimination and round reset work with no empty-slot artifacts.
- [ ] Coop: shared objective/score; a dropped or eliminated teammate doesn't end the round prematurely.
- [ ] 2v2 / 3v3: team wins/losses resolve correctly when one teammate leaves mid-round; respawn keeps the correct team side/color.
- [ ] 6-player FFA: all slots render and remain inside the arena; HUD fits six nameplates without clipping.
- [ ] `onPlayerJoined` / `onPlayerLeft` add/remove players mid-lobby without resetting scores.
- [ ] Eliminated players show a ghost while waiting to respawn; rejoining players reappear.
- [ ] Host drops mid-round → peer promoted, round continues with no restart, regardless of team.
- [ ] Non-host peer drops → remaining players continue; rejoining peer is revived on its original team.
- [ ] All peers drop → host finishes alone (or the round ends per your game rules).
- [ ] Hit/elimination happening during the migration window is not lost.
- [ ] Audio context unlocks on first `keydown` / `pointerdown` (browser autoplay policy).
- [ ] Render fit: cap scale at `1`, shrink for small screens, reserve padding around the arena **and** space for the side HUD so it never clips.

---

## Known failure modes (seen in Rumble)

| Symptom | Cause |
|---|---|
| Peer renders nothing, `[MultiGamesSDK] Error in event listener: ReferenceError` | Correction map used but never declared (`const corrections = new Map()`). |
| After migration peers freeze / diverge | `SYNC` seq restarted at 1 while peers' `lastSeq` came from the old host; add `hostId` and reset seq |
| A player never shows a triangle after rejoin | Player object reused with `alive = false, lives = 0`; revive on rejoin |
| A dead player never respawns on the promoted host | `respawnTimer` omitted from the snapshot |
| Peers hear no hit audio | `hitFlash` omitted from the snapshot |
| Arena fills the screen on small viewports | Fixed `scale = 1`; cap it and fit to arena + padding + HUD width |
| Canvas throws after "Simulate Host Drop" | SDK context is nulled; guard every SDK send with a `terminated` flag |

---

## Verify before shipping

```bash
pnpm nx dev @multigames/games          # serve libs/games locally
pnpm nx build @multigames/sdk          # if the SDK changed
```

Open `maxPlayers` tabs/windows on `?room=123456` (add `&players=N` to override the cap during testing), plus a `?solo` tab for offline fallback. Walk the checklist for your mode above, then record findings in `libs/games/<slug>/NETWORK-FINDINGS.md`.
