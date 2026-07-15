# Glorion × Claude 设计契约（重构统一规范）

所有页面重构必须遵守本契约，保证跨页一致。参考完整 mockup：
`design/claude-mockups/glorion-claude-refined.html`。

## 语言基调
暖 ivory 画布 · 珊瑚 clay 强调 · 近黑 slate 主按钮 · 深色产品面记忆点 · 衬线编辑气质。

## 颜色 —— 只用语义 CSS 变量，禁止新硬编码 hex
- `--primary` (#d97757 clay)：品牌 / 激活 / 链接 / tab-active / focus / Live 点。**克制**——不要到处涂珊瑚。
- `--accent` (#5db8a6 teal)：次要强调（如「已公开」）。
- `--info` (#6a97c2)：信息态。
- `--bg` 页面地板 · `--surface` 卡片面 · `--surface-bright` 输入/抬升。
- `--text` / `--text-muted` / `--text-faint`：墨 / 次 / 弱。
- `--border`：发丝线（墨@10%），1px。
- 主按钮：`--btn-solid` 底 + `--btn-solid-fg` 字（近黑）。次按钮：透明底 + `--border` 描边。强调 CTA（仅 AI/Live 场景）：`--primary` 底 + `#fff` 字。
- 深色卡/hero：`--surface-dark` / `--surface-dark-elev` 底，`--on-dark` / `--on-dark-soft` 字。
- 语义色：`--success` / `--error`。派生 tint 用 `--primary-10` 等或 `color-mix(in srgb, var(--x) N%, transparent)`。
- 白字仅当压在实心彩底上（= on-primary）。其余一律 token。

## 字体
- 标题 / 旅程标题 / 问候 / 阅读正文：`var(--font-display)`（Noto Serif SC + Newsreader 衬线），weight 600。
- 标签 / 导航 / 按钮 / eyebrow / 数据键：`var(--font-body)`（Inter），weight 500–600。
- 数字强调（天数/统计）：`var(--font-serif-num)` + `font-style: italic`（Newsreader 斜体）。
- eyebrow：11px / 600 / letter-spacing 1.5px / text-transform uppercase / `--text-muted` 或 `--text-faint`。

## 形状 / 间距
- 圆角：按钮/输入 `--radius-md`(12) 或 8px；卡片 `--radius-lg`(16)；pill `--radius-pill`；深色 hero 18–20px。
- 卡片内边距 16–20px；区块间距 20–24px；发丝线 1px `--border` 分隔，而非重阴影。
- 阴影克制：hover 才轻抬 `translateY(-3px)` + `0 14px 30px -16px var(--shadow)`。

## 动效
- 进场：给需要揭示的节点加 `data-reveal`，用 `useReveal()`（`src/hooks/use-reveal.ts`）在容器上加 `.in`；用内联 `style={{'--i': n}}` 做块级 stagger。曲线已在 index.css：`--ease-reveal`。
- 衬线大标题逐词：用 `<RevealText text="..." />`（`src/components/RevealText.tsx`）。
- Live 点：珊瑚呼吸环（见 mockup `.live-dot` / index.css 里可复用，或本地 keyframes）。
- hover 0.2s；press scale(0.98)。尊重 `prefers-reduced-motion`（已全局处理）。

## 组件约定（已由主线重构，勿改这些共享文件）
- 主按钮用现成 `.btn-primary`（全局，已是 slate）或 `components/ui/Button.tsx` 的 `primary`；强调 CTA 用 `Button` 的 `clay` variant。
- 输入用 `.input-field`（focus 已是 clay 环）或 `components/ui/Input.tsx`。
- 卡壳可用 `.card` 或 `.tab-card`（glass）。状态 pill 用 `.badge` + `.badge-active|draft|public|ai`。
- 弹窗 `Modal`、提示 `Toast`、分段 `Segmented`、下拉 `Dropdown`、骨架 `Skeleton` 已 token 化，直接用。

## 硬性质量底线
- 移动优先，窄屏可用；键盘 focus 可见（全局已给 outline）；`prefers-reduced-motion` 已处理。
- 不改共享 token/组件文件（`index.css`、`utils/themes.ts`、`components/ui/*`、`Modal/Toast/...`）——只改自己负责的页面 `.tsx`/`.css`。
- 保留原有功能与数据流、i18n 文案含义、可访问性属性；只改视觉与结构呈现。
- 不新增依赖。改完自查：`npm run lint` 该页无新错误。
