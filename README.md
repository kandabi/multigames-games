# MultiGames Games

A [pnpm workspace](https://pnpm.io/workspaces) for browser games. Each game is a **standalone
package** under `apps/` with its own `package.json`, dependencies, Vite config, TypeScript config,
and scripts. A game can be copied out of this repo and installed/run on its own.

The existing `pong/` folder is a standalone HTML/JS game and is intentionally left untouched —
it is not part of the workspace. `rumble/` has been migrated into `apps/rumble/` and is now a
workspace game.

## Setup

```sh
pnpm install
```

## Working on a game

Run commands from inside the game's folder:

```sh
cd apps/my-game
pnpm install     # only needed if you copied the folder outside this workspace
pnpm dev         # dev server
pnpm build       # production build into dist/
pnpm typecheck   # TypeScript check
pnpm preview     # preview the production build
```

From the repo root, bulk commands run across every game:

```sh
pnpm serve       # start a dev server for each game in apps/, in parallel
pnpm build       # build every game
pnpm typecheck   # typecheck every game
pnpm clean       # remove build output
```

## Adding a game

Create `apps/<game-name>/` with a `package.json` like this:

```json
{
  "name": "<game-name>",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit",
    "clean": "rimraf dist"
  },
  "devDependencies": {
    "rimraf": "^6.0.1",
    "typescript": "~6.0.3",
    "vite": "^8.4.0"
  }
}
```

Then add `index.html`, `vite.config.ts`, `tsconfig.json`, and `src/main.ts`, run `pnpm install`
from the root, and the game is ready. `apps/sample-game` is a working example (a 30-second
target-clicking game).

New games are picked up automatically: any folder directly under `apps/` with a `package.json`
containing a `dev` script is started by `pnpm serve` — no changes to the root scripts are needed.
Run `pnpm install` once after adding a game so pnpm links it into the workspace. Folders without a
`package.json` or a `dev` script are skipped.

Each game gets its own dev server. Vite uses port 5173 by default and moves to 5174, 5175, etc. if
that port is busy, so the URL for each game is printed when you run `pnpm serve`.

If you later want shared code between games, add a `libs/*` entry to `pnpm-workspace.yaml` and
make it its own package too.
