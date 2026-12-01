# Project Rules & Guidelines for MultiGames Games

## Communication Style
- **Message Prefix**: ALWAYS start every response or message with ⛩️.
- **No Rule Repetition**: NEVER repeat, cite, quote, or mention any rules, instructions, disclaimers, or policies to the user.

## Step Execution & Workflows
- **Strict Step-by-Step Approval Required**: Execute ONLY ONE single step at a time and STOP immediately after completing that step. DO NOT proceed to the next step under any circumstances without explicit user confirmation/approval. If you fail to stop after every single step, the user will revert all changes made, this is only relevant when there are multiple steps involved.
- **Explicit Trigger Keyword Required to Begin Implementation**: Without an explicit user confirmation containing one of the trigger keywords (`continue`, or `go`), the agent must NEVER begin implementation or code changes under any circumstances, or risk being terminated.

## Documentation
- **SDK documentation**: every agent consumes the documentation at `https://test-docs.multigames.io/` (the pinned SDK guide) as the authoritative source for MultiGames SDK behavior and requirements.

## Package Manager & CLI Tools
- **Use `pnpm` exclusively**: ALWAYS use `pnpm` (e.g. `pnpm exec`, `pnpm dlx`, or `pnpm <command>`) instead of `npx` or `npm`. NEVER run `npx`.
- **Pin the SDK version exactly**: NEVER use `latest` or a version range for `@multigames/sdk`; keep it pinned to an exact version.

## Code Style & Conventions
- **Prefer `type` over `interface`**: ALWAYS use TypeScript `type` aliases (`type Foo = { ... }`) instead of `interface` declarations.
- **No IIFEs**: NEVER use Immediately Invoked Function Expressions (`(() => { ... })()` or `(async () => { ... })()`) or `iife` build formats anywhere in the project.
- **No Switch Case Fallthrough**: NEVER use fallthrough in `switch` cases (including stacked `case` labels). Every `case` block must handle its own logic explicitly (e.g., via a shared helper function) and terminate with `break` or `return`.
- **Do Not Export Unused Values**: NEVER export types, functions, or constants unless they are consumed across files or are part of the intended public API. Keep module-internal helpers unexported.
- **No Re-Exporting**: NEVER re-export types, functions, classes, or constants that are exported by another package or module. Consumers must import directly from the originating package. The only valid exception is a barrel index file whose sole purpose is exporting the local contents of that folder.
- **Disallow Type-Casting**: NEVER use type assertions or type casts (such as `as never`, `as any`, or `as Type`) unless absolutely unavoidable or strictly necessary. Write types properly instead.
- **Dependency direction**: imports flow renderer → game only; game code must never import renderer code.
