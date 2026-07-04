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

### Design tokens (`index.css`)

All color, spacing, radius, shadow, and typography values are tokens. Never re-type a hex that already has a token:

| Token | Value | Use |
|-------|-------|-----|
| `--forest` | `#1a5c4c` | Primary brand / interactive |
| `--coral` | `#e86f5a` | Accent / destructive |
| `--sky` | `#5ba4b5` | Info / AI |
| `--ink` | `#2b2d2e` | Text |
| `--pencil` | `#6b6860` | Secondary text |
| `--smoke` | `#c4bfb4` | Disabled / borders |
| `--border` | `#e8e4dc` | Input/card borders |
| `--cream` | `#fffcf5` | Surface background |
| `--paper` | `#f6f3ee` | Page background |
| `--forest-05/10/20` | theme-aware alpha tints | Tinted backgrounds |
| `--coral-10/20`, `--sky-10` | | |
| `--ink-05/10` | | |
| `--glass-bg` / `--glass-border` | frosted surfaces | `.glass` utility |
| `--space-1..8` | `4/6/8/10/12/16/20/24 px` | Spacing scale |
| `--text-xs..2xl` | `9/11/12/13/14/16/20 px` | Typography scale |
| `--radius-sm/md/lg/xl/pill/circle` | `8/12/16/20/999/50%` | Border radius |
| `--shadow-sm/md/lg` | | Elevation |

Dark mode overrides are automatic for all tokens — use them and dark mode Just Works.

### UI primitives (`components/ui/`)

Use these instead of hand-building common controls:

- **`<Button variant="primary|secondary|ghost|destructive" size="sm|md|lg">`** — all interactive buttons. Forwards ref, supports `iconOnly` for square buttons.
- **`<IconButton aria-label="...">`** — icon-only buttons. `aria-label` is required.
- **`<Input label="..." error="..." helperText="...">`** — form inputs with label/error/helper. Wraps the existing `.input-field` class.

When adding a new interactive pattern, check `components/ui/` first. If a primitive doesn't exist but would be reused ≥3 times, extract it there.

### Rules

- Use CSS variables / tokens — never re-type a hex that already has a token (`#1A5C4C` → `var(--forest)`).
- Prefer shared primitives over ad-hoc inline styles for buttons, inputs, cards, popovers. Inline `style` is fine for genuinely dynamic values (map-driven positions, computed dimensions).
- Interactive elements: real `<button>`, `aria-label`, `minHeight: 44` touch target; not `<div onClick>`.

## Errors & data

- User-facing failures → `showToast(msg, 'error')`. Never silently swallow errors in write paths.
- No `console.log` in committed code (`console.warn`/`error` allowed).
- Server state belongs in the data layer (see below), not duplicated in component state.

## State & data fetching

- Auth = zustand (`stores/auth-store.ts`). UI-only concerns = local `useState`.
- Server data: TBD — the app has `@tanstack/react-query` installed; the target is to route all fetching through query/mutation hooks. Until that migration lands, follow the existing `useEffect`+axios pattern in the file you're editing; do not add new bespoke caches.
