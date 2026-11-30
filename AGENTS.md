# Project Rules & Guidelines for MultiGames Games

## Package Manager & CLI Tools
- **Use `pnpm` exclusively**: ALWAYS use `pnpm` (e.g. `pnpm exec`, `pnpm dlx`, or `pnpm <command>`) instead of `npx` or `npm`. NEVER run `npx`.

## Code Style & Conventions
- **No IIFEs**: NEVER use Immediately Invoked Function Expressions (`(() => { ... })()` or `(async () => { ... })()`) or `iife` build formats anywhere in the project.
- **No Switch Case Fallthrough**: NEVER use fallthrough in `switch` cases (including stacked `case` labels). Every `case` block must handle its own logic explicitly (e.g., via a shared helper function) and terminate with `break` or `return`.
- **Do Not Export Unused Values**: NEVER export types, functions, or constants unless they are consumed across files or are part of the intended public API. Keep module-internal helpers unexported.
- **No Re-Exporting**: NEVER re-export types, functions, classes, or constants that are exported by another package or module. Consumers must import directly from the originating package. The only valid exception is a barrel index file whose sole purpose is exporting the local contents of that folder.
