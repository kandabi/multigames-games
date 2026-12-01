# MultiGames Games

Browser games for the [MultiGames](https://test.multigames.io/) platform.

MultiGames is a platform for HTML5 games with a small SDK that adds real-time multiplayer over Peer to Peer (P2P) rooms. Players connect via WebRTC data channels; one client hosts the simulation and broadcasts authoritative state while the others send input and render what they receive.

## Getting started

Install dependencies once with `pnpm install`, then run these from the repo root:

| Command | What it does |
| --- | --- |
| `pnpm serve` | Start the dev server for all games. |
| `pnpm build` | Build all games. |
| `pnpm typecheck` | Check types across all games. |

To work on just Rumble, use `pnpm --filter rumble dev`.

## What lives here

| Path | What it is |
| --- | --- |
| `apps/rumble/` | The active game: Vite + TypeScript package, pinned `@multigames/sdk@0.0.2`, source split across `main.ts`, `game.ts`, `renderer.ts`. |
| `apps/pong/` | Standalone single-file HTML/canvas Pong demo. No `package.json`, no build config; loads the pinned SDK from the UMD CDN. Outside the workspace. |

## Publishing constraints

MultiGames serves a published game from a **single flat folder**: `index.html` plus any extra files at the top level next to it, referenced with plain relative paths. Subfolders such as `assets/` are not served. Limits are 2 MB for `index.html` and 20 MB of additional assets in total. See the [SDK guide's requirements](https://test-docs.multigames.io/versions/v0.0.2/index.html#requirements).

Rumble's Vite configuration is built around this: `base: './'` keeps asset URLs relative, and Rollup output names put the JS and CSS directly in `dist/` beside `index.html`. The generated `dist/` folder is gitignored.
