# Frontend Style Guide

Conventions the codebase already follows. New code should match; existing code is
migrated opportunistically (touch it → clean it). Formatting is enforced by
Prettier (`npm run format`), lint by oxlint (`npm run lint`).

## Formatting (Prettier — do not hand-fight it)

- No semicolons, single quotes, trailing commas (`all`), 2-space indent, width 120, `arrowParens: avoid`.
- Run `npm run format` before committing; `npm run format:check` in CI.

## Naming

| Thing | Convention | Example |
| --- | --- | --- |
| Component file | `PascalCase.tsx` | `AIChatPanel.tsx` |
| Non-component module | `kebab-case.ts` | `ai-chat-messages.ts` |
| Hook file | `use-*.ts` | `use-map-overlays.ts` |
| Test file | `<source>.test.ts` (match source casing) | `ai-chat-messages.test.ts` |
| Component export | `export default function Name` | `export default function Dropdown` |
| API / util module | named export (const object or fn) | `export const pointsApi = {…}` |
| Interface / domain type | `PascalCase`; component props always `interface Props` | `interface PlanPoint` |
| Union / literal alias | `type` | `type RouteMode = 'walking' \| …` |
| Internal handler | `handleX` | `handleSearchSelect` |
| Callback prop | `onX` | `onPointClick` |
| Constant | `UPPER_SNAKE_CASE` | `DAY_COLORS` |

## TypeScript

- Prefer `interface` for object shapes, `type` for unions/aliases.
- Avoid `any`. In `catch`, use `catch (err: unknown)` and narrow. For external JSON, type as `Record<string, unknown>` and validate field-by-field. (`typescript/no-explicit-any` is a warning — don't add new ones; the AMap layer is a tracked exception until typed with `@amap/amap-jsapi-types`.)
- Avoid non-null `!`; prefer explicit guards.
- Use discriminated unions for polymorphic data (see `AiStreamEvent` in `api/ai.ts`).
- Explicit return types on exported functions / API methods.
- `import type` for type-only imports (enforced by `verbatimModuleSyntax`); inline `type` for mixed imports.

## Imports

Order (no blank lines between groups): react/third-party → `../types/*` → `../api/*` → sibling components → `../utils/*` → `./local`. Default import for components, named for everything else. No barrel `index.ts` files.

## Styling

- Use CSS variables / tokens from `index.css` — never re-type a hex that already has a token (`#1A5C4C` → `var(--forest)`, etc.).
- Prefer shared primitives / classes over ad-hoc inline styles for buttons, inputs, cards, popovers. Inline `style` is fine for genuinely dynamic values (map-driven positions).
- Interactive elements: real `<button>`, `aria-label`, `minHeight: 44` touch target; not `<div onClick>`.

## Errors & data

- User-facing failures → `showToast(msg, 'error')`. Never silently swallow errors in write paths.
- No `console.log` in committed code (`console.warn`/`error` allowed).
- Server state belongs in the data layer (see below), not duplicated in component state.

## State & data fetching

- Auth = zustand (`stores/auth-store.ts`). UI-only concerns = local `useState`.
- Server data: TBD — the app has `@tanstack/react-query` installed; the target is to route all fetching through query/mutation hooks. Until that migration lands, follow the existing `useEffect`+axios pattern in the file you're editing; do not add new bespoke caches.
