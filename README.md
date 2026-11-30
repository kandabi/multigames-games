# MultiGames Games

Browser games for the [MultiGames](https://test-docs.multigames.io/) platform. Each game is self-contained and uses `@multigames/sdk` for transport only — the game owns its simulation, snapshots, input handling and rendering.

This is a pnpm workspace (`apps/*`). The workspace package is `apps/rumble`; `apps/pong` is a standalone HTML file and is intentionally not a package.

## What lives here

| Path | What it is |
| --- | --- |
| `apps/rumble/` | The active game: Vite + TypeScript package, pinned `@multigames/sdk@0.0.2`, source split across `main.ts`, `game.ts`, `renderer.ts`. |
| `apps/pong/` | Standalone single-file HTML/canvas Pong demo. No `package.json`, no build config; loads the pinned SDK from the UMD CDN. Outside the workspace. |
| `.agy/skills/create-multigames-game/SKILL.md` | The MultiGames architecture and netcode playbook: authority model, migration checklist, debug overlay, player-count checks, known failure modes. Its paths and commands target an older `libs/games/<slug>/` layout; the architecture rules still apply. |

`apps/sample-game` does not exist, though a stale importer for it remains in `pnpm-lock.yaml`.

## How MultiGames works

One player's game is the **Host** and runs the simulation. Everyone else sends input packets to the Host and renders the state it sends back. The SDK handles signaling, room/lobby state, roster, host promotion, WebRTC star topology and reconnect callbacks; it never owns game state.

- **Two channels:** `sendPacket`/`onPacket` is unreliable and unordered (high-frequency input and snapshots); `sendEvent`/`onEvent` is reliable and ordered (round resets, scores, match restarts).
- **Single-player:** when `session.mode === 'SINGLEPLAYER'` the SDK skips networking entirely, so one game works both solo and multiplayer.
- **Session context:** `sdk.init()` returns `mode`, `roomCode`, `isHost`, `localPlayer`, `players` and `lobby` (including `hostId`).
- **URL parameters:** `?room`, `?name` and `?host` are understood by the SDK. Games may add their own; Rumble understands `?solo` and a six-digit `?room`, and ignores both while embedded in the platform iframe.
- **Ads:** `showAd` supports rewarded and interstitial ads; outside the iframe a completed view is simulated for local testing.

Code ownership follows a strict direction: `main.ts` owns SDK lifecycle, wire protocol, input and the frame loop; `game.ts` owns rules, physics, AI, audio, snapshots and state repair; `renderer.ts` only draws and imports `FIELD` from `game.ts`. Game code never touches raw WebSockets or `RTCPeerConnection`.

## Rumble

Four-player free-for-all in a circular arena. Each player has three lives and the first to three round wins takes the match. Movement is WASD or arrow keys; Space charges a boost and releasing it dashes (a quick tap fires an uncharged dash). Boosting into someone knocks them back; being pushed outside the arena eliminates you and costs a life, followed by a respawn at part of the arena radius. Touch devices get an on-screen joystick and BOOST button instead.

Solo matches are one human against three bots of varying difficulty. Multiplayer has no bots and caps at four players, with the Host running authoritative physics. Peers stream input on the PACKET channel while the Host broadcasts full `SYNC_STATE` snapshots at roughly 30 Hz; peers dead-reckon between snapshots and converge with gradual corrections (snapping when far off). Snapshots carry every field needed to continue after a host migration, including lives, respawn timers, cooldowns, round flags and scores, and stale-host packets are rejected by `hostId` and sequence number.

Press **I** for the debug HUD: role, room, peer count, packet sequence in/out, dropped packets, state age (green/yellow/red thresholds), migration count, host id and migration latency. Hosts also get a "Simulate Host Drop" button for testing migration and reconnection; all later sends are guarded so the SDK's nulled context cannot crash the frame loop.

The presentation recently gained a follow camera: `renderer.ts` zooms the world 1.6×, eases toward the living local player with a 110 ms time constant, falls back to the arena center when dead or spectating, and applies no clamp or clip — the arena can leave the viewport at the edges. HUD, overlays and the debug panel stay in fixed stage space. The arena radius is 331, and the backdrop adds a parallax starfield with twinkling stars, drifting nebula glows, animated motes and a slowly moving grid. Audio is synthesized with WebAudio on first input, so there are no external sound files.

## Pong

A legacy single-file canvas Pong game, first to seven. The Host controls the left paddle and a peer the right; W/S, arrow keys, or pointer/touch Y position move the controlled paddle, and Space or a click restarts after game over. It uses host-authoritative physics with normalized `SYNC_STATE` broadcasts and `GAME_OVER`/`GAME_RESTART` events, and calls an interstitial ad on game over.

## Publishing constraints

MultiGames serves a published game from a **single flat folder**: `index.html` plus any extra files at the top level next to it, referenced with plain relative paths. Subfolders such as `assets/` are not served. Limits are 2 MB for `index.html` and 20 MB of additional assets in total. See the [SDK guide's requirements](https://test-docs.multigames.io/versions/v0.0.2/index.html#requirements).

Rumble's Vite configuration is built around this: `base: './'` keeps asset URLs relative, and Rollup output names put the JS and CSS directly in `dist/` beside `index.html`. The generated `dist/` folder is gitignored.

## Conventions

- `pnpm` is the only package manager used here; `npx` is never used.
- The SDK version is pinned exactly — never `latest`.
- No IIFEs or `iife` build format in source; no switch-case fallthrough.
- Only export values consumed across files or intended as public API; never re-export another module's exports.
- Dependency direction is renderer → game only; game code never imports renderer code.
