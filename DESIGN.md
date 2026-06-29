# 旅游规划网站设计文档

日期：2026-06-29
状态：设计稿

## 1. 背景与目标

本项目是一个面向个人和结伴出行用户的旅游规划网站。用户可以登录后创建行程，在地图上搜索地点、添加标点、组织路线、保存规划，并与搭子共享协作。平台也支持公开展示规划，其他用户可以查看、评分和评价。

系统需要同时服务三类入口：

1. Web 前端：面向普通用户，优先适配手机端。
2. 后端 API：面向 Web、未来移动端、管理能力和第三方集成。
3. MCP 接口：面向 Agent，让 Agent 可以代用户执行标点、规划、算路、保存等操作。

核心设计原则是前后端分离、API 优先、后端能力可复用、地图密钥不暴露、用户数据和协作权限可控。

## 2. 需求范围

### 2.1 MVP 需求

1. 支持用户注册、登录、退出登录。
2. 使用高德地图作为地图展示、地点搜索、地理编码和路线规划服务。
3. Web 页面适配手机端，移动端为首要体验。
4. 支持地图标点、点位排序、路线规划和路线展示。
5. 支持保存、编辑、删除自己的旅游规划。
6. 支持搭子模式：一个规划可以邀请另一个用户共享查看或共同编辑。
7. 支持查看其他用户公开的规划，并进行评分和评价。
8. 暴露 MCP 接口，支持 Agent 调用标点、路线规划、保存规划、查询规划等能力。

### 2.2 非 MVP 需求

以下能力暂不进入第一版，但设计上保留扩展空间：

- 多人实时协同编辑。
- 酒店、机票、门票预订。
- 支付、商业化订单。
- 离线地图。
- 复杂社区推荐流和内容审核后台。
- 原生 iOS/Android App。
- 自动生成完整旅行攻略文章。

## 3. 用户角色

| 角色 | 说明 | 核心权限 |
| --- | --- | --- |
| 游客 | 未登录用户 | 浏览公开规划、查看地图基础内容 |
| 登录用户 | 已注册用户 | 创建、保存、编辑自己的规划，评分和评价公开规划 |
| 规划拥有者 | 某个规划的创建者 | 管理规划、邀请搭子、设置公开状态、删除规划 |
| 搭子成员 | 被邀请加入规划的用户 | 根据权限查看或编辑共享规划 |
| Agent | 通过 MCP 接入的自动化客户端 | 在用户授权范围内调用规划工具 |
| 管理员 | 后续后台角色 | 内容治理、用户处理、数据统计 |

## 4. 核心用户流程

### 4.1 创建规划

1. 用户登录。
2. 点击“新建规划”。
3. 输入标题、目的地城市、出行日期、人数、备注。
4. 在地图上搜索地点或直接点击地图添加标点。
5. 为每个标点补充名称、地址、预计停留时长、备注、标签。
6. 拖拽调整标点顺序。
7. 选择交通方式，生成路线。
8. 保存规划。

### 4.2 搭子共享

1. 规划拥有者进入共享设置。
2. 输入搭子用户 ID、手机号、邮箱或站内用户名。
3. 设置权限：只读或可编辑。
4. 系统生成邀请记录。
5. 搭子接受邀请后进入规划。
6. 后端按规划成员权限控制所有读写操作。

MVP 阶段不做多人同时编辑冲突合并。若两人几乎同时修改，后端通过版本号检测冲突，提示客户端刷新后再提交。

### 4.3 公开查看、评分和评价

1. 用户将规划设置为公开。
2. 其他用户可以在公开列表中按城市、天数、评分、创建时间筛选。
3. 进入详情页查看标点、路线、描述和评论。
4. 登录用户可以评分和评价。
5. 同一用户对同一规划只能有一个有效评分，可修改自己的评分。

### 4.4 Agent 调用规划能力

1. 用户在支持 MCP 的客户端中连接旅游规划 MCP 服务。
2. Agent 通过 MCP 获取可用工具列表。
3. 用户授权后，Agent 可以搜索地点、创建规划、添加标点、计算路线、保存规划、查询公开规划。
4. MCP 服务将请求转成后端应用服务调用。
5. 所有 MCP 写操作都需要用户身份、权限校验和审计日志。

示例 Agent 任务：

- “帮我做一个上海三天两晚亲子游规划。”
- “把外滩、豫园、上海博物馆加到我的上海规划里，并按步行最顺路线排序。”
- “查一下杭州两天游评分最高的公开规划。”

## 5. 产品功能设计

### 5.1 登录与账号

MVP 支持手机号验证码或邮箱验证码二选一。若需要更快落地，可以先使用邮箱验证码加密码登录。

后端能力：

- 注册用户。
- 登录并签发访问令牌。
- 刷新令牌。
- 退出登录。
- 获取当前用户信息。
- 修改昵称、头像。

安全要求：

- 密码必须哈希存储，推荐 Argon2id。
- 登录失败需要限流。
- 所有鉴权 API 使用 HTTPS。
- 令牌存储应支持 Web 和未来移动端。Web 推荐使用 HttpOnly Cookie 或短期 Access Token + Refresh Token。

### 5.2 地图与标点

Web 前端使用高德地图 JS API 2.0 展示地图、覆盖物和交互控件。地点搜索、地理编码、逆地理编码、路径规划优先通过后端代理调用高德 Web 服务 API，避免把敏感密钥直接暴露给前端。

标点字段：

- 名称。
- 地址。
- 经纬度。
- POI ID。
- 城市。
- 类型标签。
- 预计停留时间。
- 用户备注。
- 排序序号。

地图交互：

- 搜索 POI 后添加。
- 点击地图添加自定义点。
- 拖拽标点微调位置。
- 拖拽列表调整游玩顺序。
- 删除标点。
- 展示路线折线、距离、预计耗时。

### 5.3 路线规划

MVP 支持以下交通方式：

- 步行。
- 驾车。
- 公交。
- 骑行。

路线规划策略：

- 前端发送规划 ID、点位顺序和交通方式。
- 后端读取点位坐标，调用高德路径规划 2.0。
- 后端保存路线摘要和必要的路线几何信息。
- 前端展示路线折线、总距离、总耗时、分段信息。

注意事项：

- 高德路线结果会随道路、数据和算法变化而变化，系统保存的是某次计算结果的快照。
- 如果用户调整点位顺序或交通方式，需要重新计算路线。
- 超过高德接口限制的场景需要提示用户拆分路线。

### 5.4 规划保存与版本

规划包含基础信息、点位列表、路线结果、共享成员和公开设置。

为了支持协作和未来恢复历史，后端保存 `version` 字段：

- 每次修改规划时，客户端提交当前版本。
- 后端只接受版本匹配的更新。
- 更新成功后版本号递增。
- 版本不匹配时返回冲突错误。

MVP 可以只保存当前状态和审计日志，不提供完整历史回滚 UI。

### 5.5 搭子模式

搭子模式是规划级协作，而不是全站好友系统。

权限模型（MVP 精简为两种角色）：

| 权限 | 能力 |
| --- | --- |
| owner | 查看、编辑、删除、共享、公开设置 |
| editor | 查看、编辑标点和路线、保存修改 |

只读查看通过公开链接（`visibility = shared` 时仅凭链接可查看）替代独立的 viewer 角色，降低权限模型复杂度。后续迭代可扩展 viewer 角色。

邀请状态：

- pending：待接受。
- accepted：已接受。
- declined：已拒绝。
- revoked：已撤销。

MVP 限制：

- 一个规划最多邀请一个搭子。
- 后续可扩展为多人规划。

### 5.6 公开规划、评分和评价

规划公开字段：

- `visibility = private | shared | public`
- `published_at`
- `public_summary`
- `cover_image_url`

公开规划列表：

- 按目的地城市筛选。
- 按天数筛选。
- 按评分排序。
- 按发布时间排序。

评分规则：

- 1 到 5 分。
- 登录用户才能评分。
- 不能给自己的规划评分。
- 每个用户对每个规划只有一条评分记录。

评价规则：

- 登录用户才能评价。
- 用户只能删除自己的评价。
- 后续管理员可删除违规评价。
- 文本内容需要长度限制和基础敏感词/垃圾内容防护。

### 5.7 AI 规划助手

平台内置 AI 规划能力，用户无需外部 Agent 客户端即可通过对话完成旅游规划。后端集成 LLM API（推荐 Claude），AI 通过调用后端同一套 application service 完成操作。

AI 能力完全融入编辑器，不设独立页面。地图交互和手动操作始终是第一公民，AI 是增强层，用户随时可以忽略 AI 建议，纯手动完成所有操作。

三种使用模式可自由切换和混合：

#### 5.7.1 模式一：AI 起草 + 手动调整

用户在新建规划时输入一段自然语言描述，AI 自动生成完整行程草稿，然后用户在编辑器中手动调整：

1. 新建规划页面提供两个入口："手动创建"和"AI 帮我规划"。
2. 选择 AI 规划后，输入意图，例如"上海三天两晚亲子游，住在外滩附近"。
3. 后端将用户意图发送给 LLM，LLM 通过 function calling 调用 application service（搜索地点、创建规划、添加标点、计算路线）。
4. 生成完成后直接跳转到编辑页，用户看到的是一个已经有标点和路线的编辑器。
5. AI 生成的标点使用虚线样式标记（区别于手动添加的实线标记），但操作方式完全一致：拖拽、编辑、删除。用户确认（点击标点或保存）后变为实线。
6. 后续所有调整都是手动操作，与纯手动模式体验一致。

#### 5.7.2 模式二：手动为主 + 对话式 AI 助手

用户在编辑页手动规划过程中，随时通过底部抽屉的"AI"tab 唤起对话助手：

1. 底部抽屉 tab 栏：标点 | 路线 | AI。点击"AI"切换到对话面板。
2. 用户可以基于当前规划上下文提问，AI 能看到当前规划的所有标点、路线和设置。
3. AI 的回答可以是纯文字建议，也可以是操作建议（添加标点、调整顺序、重新算路）。
4. 操作建议以卡片形式展示，用户点击"采用"或"忽略"。点击"采用"后标点出现在地图上。
5. 对话不阻塞手动操作——用户随时可以切回"标点"或"路线"tab 继续手动编辑。

对话示例：

- "帮我在豫园和外滩之间加一个午饭地点，要本帮菜。"
- "把第二天的行程按距离最短重新排序。"
- "下午三点之后有什么适合带孩子的室内活动？"

#### 5.7.3 模式三：手动操作 + AI 实时智能建议

用户纯手动标点和规划路线时，AI 根据上下文主动提供建议，用户可选择采用或忽略：

触发时机和建议类型：

| 用户操作 | AI 建议 | 展示方式 |
| --- | --- | --- |
| 添加一个标点后 | 推荐附近相关地点（同类景点、餐厅、酒店） | 地图上显示 2-3 个虚线推荐标记 + 底部浮层卡片 |
| 添加多个标点后 | 推荐最优游玩顺序 | 底部提示条："AI 建议调整顺序，预计节省 40 分钟"，点击查看 |
| 两个标点间距离过远 | 推荐中间休息点或交通方式 | 路线上标注提示："步行 3.2km 较远，建议打车或加一个中间点" |
| 选择交通方式后 | 展示备选路线对比 | 底部弹出路线对比卡片，显示时间和距离差异 |
| 标点集中在某个区域 | 推荐附近遗漏的热门地点 | 地图边缘显示推荐气泡："附近还有 XX，要加入吗？" |
| 一天行程过满或过空 | 提示行程合理性 | 顶部提示条："第 2 天有 6 个标点，预计需要 10 小时，建议分散到第 3 天" |

交互原则：

- AI 建议显示为非侵入式浮层或虚线标记，不打断手动操作。
- 推荐标记在地图上用半透明虚线圆点展示，点击显示详情卡片，可一键"加入行程"。
- 底部提示条可向右滑动忽略，不再重复提示同类建议。
- 用户在设置中可关闭智能建议（全局开关）。
- 建议请求异步发送，不阻塞地图交互和标点操作。
- 同一时刻最多展示一条底部提示和 3 个地图推荐标记，避免信息过载。

#### 5.7.4 AI 建议的地图展示

AI 推荐的标点和手动添加的标点在视觉上有明确区分：

| 元素 | 手动标点 | AI 推荐标点 |
| --- | --- | --- |
| 地图标记 | 实线彩色圆点（coral/forest/sky） | 虚线半透明圆点，带微弱脉冲动画 |
| 标点列表 | 正常显示，可拖拽排序 | 带"AI 推荐"小标签，操作方式一致 |
| 确认后 | 无变化 | 虚线变实线，标签消失，融入行程 |
| 路线标记 | 实线 | 虚线，确认后变实线 |

#### 5.7.5 AI 后端架构

```text
前端 (React)
  ↓ SSE
后端 AI Service
  ↓ LLM API (Claude)
  ↓ function calling
Application Services (同 REST API 和 MCP 共享)
  ↓
Domain / Infrastructure
```

AI Service 模块职责：

- 管理对话上下文（conversation history）。
- 将用户消息和当前规划状态组装为 LLM prompt。
- 定义 function calling 工具集，映射到 application service 方法。
- 流式返回 LLM 响应给前端（SSE）。
- 接收前端的"上下文变更"事件（用户添加/删除标点），更新 AI 的规划感知，触发智能建议。
- 对 AI 生成内容做安全过滤（Prompt Injection 防护同 11.6）。

AI Service 的 function calling 工具集复用 MCP 工具的 application service 层，但调用方式不同：MCP 是外部协议适配，AI Service 是内部进程调用。两者共享同一套业务逻辑和权限检查。

#### 5.7.6 AI 相关限制

- 每个用户每天 AI 对话次数限制（MVP 建议 20 次/天）。
- 智能建议不计入对话次数限制，但有独立限流（每分钟 5 次建议请求）。
- 单次对话最大轮次限制（MVP 建议 20 轮）。
- AI 生成内容同样经过安全过滤和审计记录。
- AI 操作同样受乐观锁版本控制，与手动编辑一致。
- AI 不可执行删除规划、修改共享权限等高风险操作，仅限标点和路线编辑。

### 5.8 MCP 接口

MCP 服务用于把旅游规划能力暴露给外部 Agent 客户端。MCP 服务不直接绕过业务规则，而是调用后端同一套应用服务。

推荐将 MCP 能力拆成独立进程或独立模块：

- `api-server`：提供 REST/JSON API，服务 Web 和未来移动端。
- `mcp-server`：提供 MCP 工具、资源和提示词，复用业务服务和数据库访问层。
- 两者共享 `domain`、`application`、`infrastructure` 代码。

MCP 工具设计：

| 工具名 | 用途 | 是否写操作 | 所需 scope |
| --- | --- | --- | --- |
| `search_places` | 按关键词、城市、经纬度搜索地点 | 否 | `map:search` |
| `geocode_address` | 地址转经纬度 | 否 | `map:search` |
| `reverse_geocode` | 经纬度转地址 | 否 | `map:search` |
| `create_trip_plan` | 创建新规划 | 是 | `plans:write` |
| `update_trip_plan` | 更新规划元数据（标题、日期、描述等） | 是 | `plans:write` |
| `delete_trip_plan` | 删除规划 | 是 | `plans:delete` |
| `get_trip_plan` | 获取规划详情 | 否 | `plans:read` |
| `list_my_trip_plans` | 获取当前用户的规划列表 | 否 | `plans:read` |
| `list_public_trip_plans` | 搜索公开规划 | 否 | `plans:read` |
| `add_plan_point` | 给规划添加标点 | 是 | `points:write` |
| `update_plan_point` | 更新标点信息 | 是 | `points:write` |
| `reorder_plan_points` | 调整标点顺序 | 是 | `points:write` |
| `remove_plan_point` | 删除标点 | 是 | `points:write` |
| `calculate_route` | 根据标点和交通方式计算路线 | 是 | `routes:write` |
| `share_trip_plan` | 邀请搭子共享规划 | 是 | `plans:share` |
| `rate_trip_plan` | 给公开规划评分 | 是 | `reviews:write` |
| `comment_trip_plan` | 给公开规划评价 | 是 | `reviews:write` |

MCP 资源设计：

| 资源 URI 模板 | 说明 |
| --- | --- |
| `trip://plans/{plan_id}` | 单个规划详情 |
| `trip://plans/{plan_id}/points` | 规划标点列表 |
| `trip://plans/{plan_id}/route` | 规划当前路线 |
| `trip://users/{user_id}/plans` | 用户的规划列表 |

公开规划搜索通过 `list_public_trip_plans` 工具实现（支持城市、关键词等参数），不再作为资源暴露，因为 MCP 资源 URI 不应包含查询参数。

MCP scope 定义：

| Scope | 说明 |
| --- | --- |
| `plans:read` | 读取自己的规划和公开规划 |
| `plans:write` | 创建和更新规划 |
| `plans:delete` | 删除规划 |
| `plans:share` | 邀请搭子 |
| `points:write` | 添加、更新、排序、删除标点 |
| `routes:write` | 计算路线 |
| `map:search` | 搜索地点、地理编码 |
| `reviews:write` | 评分和评论 |

MCP 安全要求：

- MCP 调用必须绑定真实用户身份。
- 写操作必须要求明确用户授权。
- 工具输入必须使用 JSON Schema 校验。
- 所有写操作记录 `actor_type = agent`、`tool_name`、`request_id`、`user_id`、`session_id`。
- 不允许 MCP 工具接收任意系统命令或文件路径。
- 对地图搜索、路线计算、规划写入分别限流，防止 Agent 循环调用导致费用失控。
- Agent 只能操作 `agent_grants.plan_ids` 范围内的规划，`plan_ids` 为 null 时允许操作所有规划。

MCP 限流策略：

| 操作类别 | 限流维度 | 限制 |
| --- | --- | --- |
| 地图搜索（search/geocode） | user_id + mcp_client_id | 60 次/分钟 |
| 规划读操作 | user_id | 120 次/分钟 |
| 规划写操作 | user_id + mcp_client_id | 20 次/分钟 |
| 路线计算 | user_id | 10 次/分钟 |
| 评分/评论 | user_id | 10 次/分钟 |

MCP 写操作确认机制：

高风险写操作（`delete_trip_plan`、`share_trip_plan`、批量操作）需要服务端和客户端双重确认：

1. 服务端在执行前返回操作摘要（`confirmation_required: true`，包含影响描述）。
2. MCP Host 侧提示用户确认。
3. Agent 需带回 `confirmation_token` 二次调用才真正执行。
4. `confirmation_token` 有效期 5 分钟，一次性使用。

这确保即使恶意 Agent 跳过客户端确认提示，服务端仍不会执行高风险操作。

MCP 传输与授权：

- 本地开发可支持 stdio transport，便于在本机 Agent 客户端中调试。
- 生产环境优先支持 Streamable HTTP，便于部署、鉴权、限流和审计。
- MCP Client 需要先完成用户授权，拿到用户绑定的短期访问令牌。
- 令牌有效期 1 小时，过期后需重新授权。授权支持撤销（立即生效）。
- 令牌 scope 由 `agent_grants.scopes` 控制，且不超过 `mcp_clients.allowed_scopes` 范围。

### 5.8 多端复用策略

后端以 API-first 方式设计，Web 和未来移动端都通过同一套 REST API 使用业务能力。

复用边界：

- 用户、规划、标点、路线、共享、评分、评论等业务能力全部在后端实现。
- Web 前端只使用高德 JS API 做地图渲染和交互展示。
- 未来移动端可以使用原生地图 SDK 或 WebView 地图，但仍复用后端账号、规划、路线、共享和评价 API。
- MCP 也复用同一套 application service，避免 Agent 接口和普通 API 行为不一致。

API 版本策略：

- 第一版 REST API 使用 `/api` 前缀。
- 当移动端发布后，如需破坏性变更，引入 `/api/v2`，旧版本保留兼容窗口。
- OpenAPI 文档作为 Web、移动端和测试的共同契约。

## 6. 架构设计

### 6.1 总体架构

```mermaid
flowchart LR
  Web[Web 前端<br/>React/Vite/TypeScript] --> API[Rust API Server<br/>Axum]
  Web -->|SSE| AI[AI Service]
  Mobile[未来移动端] --> API
  Agent[MCP Host / Agent] --> MCP[MCP Server<br/>Rust RMCP]
  MCP --> App[Application Services]
  API --> App
  AI -->|function calling| App
  AI --> LLM[LLM API<br/>Claude]
  App --> Domain[Domain Model]
  App --> DB[(PostgreSQL)]
  App --> Cache[In-Memory Cache<br/>moka]
  App --> MapProxy[Map Provider Adapter<br/>tower::timeout + 熔断]
  MapProxy --> AMap[高德地图 Web 服务 API]
  Web --> AMapJS[高德地图 JS API 2.0]
```

### 6.2 前后端分离

前端只负责 UI、地图交互、用户操作状态和 API 调用。后端负责：

- 账号与鉴权。
- 规划业务规则。
- 权限控制。
- 数据持久化。
- 高德 Web 服务代理。
- MCP 工具实现。
- 审计、限流和错误处理。

前端不直接写数据库，不保存地图安全密钥，不实现可被绕过的核心权限逻辑。

### 6.3 后端是否使用 Rust

可以使用 Rust，且适合本项目。

推荐后端技术栈：

- Web 框架：Axum。
- 异步运行时：Tokio。
- 数据库：PostgreSQL。
- 数据库访问：SQLx。
- 缓存：moka（进程内 LRU，MVP 阶段足够）。后续 DAU 超过 10k 时引入 Redis 做分布式缓存和限流。
- 限流：MVP 使用 tower-governor 中间件（基于内存），后续可切换 Redis 后端。
- API 文档：OpenAPI，推荐 `utoipa`。
- 序列化与校验：Serde + validator/garde。
- 鉴权：JWT 或服务端 Session。
- MCP：官方 Rust MCP SDK（RMCP）或兼容的 Rust MCP SDK。

Rust 的优势：

- 类型系统适合定义清晰的数据模型和权限边界。
- 性能和资源占用优秀，适合地图代理、MCP 工具调用和未来多端 API。
- Axum 基于 Tower 中间件生态，适合统一处理鉴权、日志、限流、超时和追踪。
- 后端代码可以按 domain/application/infrastructure 分层，REST API 和 MCP 共用业务逻辑。

Rust 的成本：

- 开发速度通常慢于 Node.js/Python。
- 团队需要熟悉 Rust 异步、生命周期、错误处理和编译器反馈。
- MCP Rust SDK 生态仍在快速变化，需要锁定版本并封装适配层。

结论：如果项目重视长期稳定、类型安全、多端复用和 Agent 工具能力，Rust 是合适的。若目标是极短时间做演示原型，可以先用 Node.js；但本设计推荐 Rust。

### 6.4 方案比较

| 方案 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- |
| Rust API + 独立 MCP 适配层 | 类型安全、性能好、后端能力可复用，适合长期维护 | 初期开发速度较慢 | 推荐 |
| Node.js 全栈快速原型 | 开发快、生态成熟、前后端语言统一 | 长期类型边界和运行时稳定性弱于 Rust | 适合短期 Demo |
| 前端直连高德 + 简单后端 | 实现最快 | 密钥暴露、权限难控、移动端和 MCP 复用差 | 不推荐 |

推荐方案是 Rust API + 独立 MCP 适配层。它把核心业务能力集中在后端，Web、移动端和 Agent 都通过受控接口使用能力，后期扩展成本最低。

## 7. 后端模块划分

建议采用 workspace 结构：

```text
backend/
  Cargo.toml
  crates/
    domain/
      src/
    application/
      src/
    infrastructure/
      src/
    api-server/
      src/
    mcp-server/
      src/
    migration/
```

模块职责：

| 模块 | 职责 |
| --- | --- |
| `domain` | 用户、规划、标点、路线、评分、共享权限等核心类型和规则 |
| `application` | 用例服务，如创建规划、添加标点、共享规划、评分 |
| `infrastructure` | PostgreSQL、moka 缓存、高德 API、对象存储、邮件/短信 |
| `api-server` | REST API 路由、鉴权中间件、OpenAPI、错误映射 |
| `mcp-server` | MCP 工具、资源、提示词、Agent 调用鉴权 |
| `ai-service` | LLM 对话管理、function calling 工具定义、SSE 流式响应、对话上下文存储 |
| `migration` | 数据库迁移 |

关键原则：

- API 层和 MCP 层只做协议适配，通过 trait object（如 `Arc<dyn TripPlanService>`）注入 application service，避免 API 和 MCP 直接依赖具体实现，支持独立编译和部署。
- 所有业务判断放到 application/domain。domain 和 application 必须零外部 IO 依赖（不依赖 infrastructure 类型）。CI 中通过 `cargo tree --invert domain` 检查防止泄漏。
- 高德 API 封装在 `MapProvider` trait 后面，避免业务层绑定供应商。infrastructure 层使用 `tower::timeout` 和熔断器（如 `tower::retry` + 自定义 circuit breaker）包装高德调用，超时或连续失败时返回缓存结果或友好降级提示，防止高德不可用导致整个规划功能瘫痪。
- 写操作统一经过权限检查和审计记录。

## 8. 数据模型

### 8.0 通用设计原则

软删除策略：所有业务主表（`trip_plans`、`plan_points`、`plan_routes`、`comments`）统一使用 `deleted_at` 字段实现软删除。查询时需加 `WHERE deleted_at IS NULL` 过滤。`users`、`ratings`、`audit_logs`、`plan_members` 不做软删除——用户注销走独立流程，评分可硬删+重评，审计日志永不删除，成员通过 status 管理生命周期。

外键约束：所有关联字段声明外键。核心关系使用 `ON DELETE RESTRICT` 防止误删级联丢失数据。`plan_points`、`plan_routes` 对 `plan_id` 使用 `ON DELETE CASCADE`（随规划一起删除）。`ratings`、`comments` 对 `plan_id` 使用 `ON DELETE CASCADE`，对 `user_id` 使用 `ON DELETE SET NULL`（用户注销后保留评价内容，显示"已注销用户"）。

认证约束：`users` 表添加 CHECK 约束 `CHECK (email IS NOT NULL OR phone IS NOT NULL)`，确保至少有一种认证方式。

### 8.1 users

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 用户 ID |
| email | text nullable | 邮箱 |
| phone | text nullable | 手机号 |
| password_hash | text nullable | 密码哈希 |
| display_name | text | 昵称 |
| avatar_url | text nullable | 头像 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

约束：

- `CHECK (email IS NOT NULL OR phone IS NOT NULL)`
- `UNIQUE(email)` WHERE email IS NOT NULL
- `UNIQUE(phone)` WHERE phone IS NOT NULL

索引：

- `idx_users_email` ON `email` WHERE email IS NOT NULL
- `idx_users_phone` ON `phone` WHERE phone IS NOT NULL

### 8.2 trip_plans

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 规划 ID |
| owner_id | uuid | 创建者，FK → users(id) ON DELETE RESTRICT |
| title | text | 标题 |
| destination_city | text | 目的地城市 |
| start_date | date nullable | 出发日期 |
| end_date | date nullable | 结束日期 |
| description | text nullable | 描述 |
| visibility | enum | private/shared/public |
| cover_image_url | text nullable | 封面 |
| version | int | 乐观锁版本，默认 1 |
| published_at | timestamptz nullable | 公开时间 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |
| deleted_at | timestamptz nullable | 软删除时间 |

移除 `days` 字段，天数由 `end_date - start_date + 1` 推导，避免双写不一致。若 `start_date` 或 `end_date` 为空，前端显示"待定"。

索引：

- `idx_trip_plans_owner` ON `(owner_id)` WHERE deleted_at IS NULL
- `idx_trip_plans_city_published` ON `(destination_city, published_at DESC)` WHERE visibility = 'public' AND deleted_at IS NULL
- `idx_trip_plans_visibility` ON `(visibility, published_at DESC)` WHERE deleted_at IS NULL

### 8.3 plan_points

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 标点 ID |
| plan_id | uuid | 规划 ID，FK → trip_plans(id) ON DELETE CASCADE |
| day_index | int | 第几天 |
| sort_order | int | 当天顺序 |
| name | text | 名称 |
| address | text nullable | 地址 |
| amap_poi_id | text nullable | 高德 POI ID |
| longitude | decimal | 经度 |
| latitude | decimal | 纬度 |
| stay_minutes | int nullable | 停留时长 |
| tags | text[] | 标签 |
| note | text nullable | 备注 |
| created_by | uuid | 创建者，FK → users(id) ON DELETE RESTRICT |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |
| deleted_at | timestamptz nullable | 软删除时间 |

约束：

- `CHECK (longitude BETWEEN -180 AND 180)`
- `CHECK (latitude BETWEEN -90 AND 90)`
- `CHECK (stay_minutes >= 0)`

索引：

- `idx_plan_points_plan_day_sort` ON `(plan_id, day_index, sort_order)` WHERE deleted_at IS NULL

### 8.4 plan_routes

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 路线 ID |
| plan_id | uuid | 规划 ID，FK → trip_plans(id) ON DELETE CASCADE |
| day_index | int | 第几天 |
| mode | enum | walking/driving/transit/bicycling |
| provider | text | amap |
| distance_meters | int | 总距离 |
| duration_seconds | int | 预计耗时 |
| polyline | jsonb | 路线折线 |
| steps | jsonb | 分段信息 |
| raw_snapshot | jsonb | 高德返回摘要快照 |
| created_at | timestamptz | 创建时间 |
| deleted_at | timestamptz nullable | 软删除时间 |

JSONB 字段说明：`polyline` 和 `steps` 仅用于前端渲染，不做服务端路径分析。若未来需要做里程统计或途经点检索，应迁移为 PostGIS geometry 类型。当前 JSONB 是 MVP 阶段的合理折中。

索引：

- `idx_plan_routes_plan_day` ON `(plan_id, day_index)` WHERE deleted_at IS NULL

### 8.5 plan_members

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 成员记录 ID |
| plan_id | uuid | 规划 ID，FK → trip_plans(id) ON DELETE CASCADE |
| user_id | uuid | 成员用户，FK → users(id) ON DELETE CASCADE |
| role | enum | owner/editor |
| status | enum | pending/accepted/declined/revoked |
| invited_by | uuid | 邀请人，FK → users(id) ON DELETE RESTRICT |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

MVP 精简：角色仅保留 owner 和 editor。只读查看通过公开链接（visibility=shared 时仅凭链接可查看）替代 viewer 角色，降低权限模型复杂度。后续迭代可扩展 viewer 角色。

约束：

- `UNIQUE(plan_id, user_id)`

索引：

- `idx_plan_members_user` ON `(user_id, status)` WHERE status = 'accepted'
- `idx_plan_members_plan` ON `(plan_id, status)`

### 8.6 ratings

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 评分 ID |
| plan_id | uuid | 规划 ID，FK → trip_plans(id) ON DELETE CASCADE |
| user_id | uuid nullable | 评分用户，FK → users(id) ON DELETE SET NULL |
| score | int | 1-5 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

约束：

- `UNIQUE(plan_id, user_id)` WHERE user_id IS NOT NULL
- `CHECK (score BETWEEN 1 AND 5)`

索引：

- `idx_ratings_plan` ON `(plan_id)`

### 8.7 comments

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 评论 ID |
| plan_id | uuid | 规划 ID，FK → trip_plans(id) ON DELETE CASCADE |
| user_id | uuid nullable | 评论用户，FK → users(id) ON DELETE SET NULL |
| content | text | 内容 |
| status | enum | visible/hidden/deleted |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |
| deleted_at | timestamptz nullable | 软删除时间 |

约束：

- `CHECK (char_length(content) BETWEEN 1 AND 2000)`

索引：

- `idx_comments_plan` ON `(plan_id, created_at DESC)` WHERE deleted_at IS NULL

### 8.8 audit_logs

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 日志 ID |
| actor_user_id | uuid nullable | 操作用户 |
| actor_type | enum | user/agent/admin/system |
| action | text | 操作名 |
| target_type | text | 对象类型 |
| target_id | text nullable | 对象 ID（text 类型兼容非 uuid 标识） |
| request_id | text | 请求 ID |
| session_id | text nullable | 会话 ID，用于串联同一 Agent 会话的多步操作 |
| metadata | jsonb | 元数据 |
| created_at | timestamptz | 创建时间 |

审计日志永不删除，append-only。日志量大时建议按月分区。

索引：

- `idx_audit_logs_actor` ON `(actor_user_id, created_at DESC)` WHERE actor_user_id IS NOT NULL
- `idx_audit_logs_target` ON `(target_type, target_id, created_at DESC)`
- `idx_audit_logs_request` ON `(request_id)`
- `idx_audit_logs_session` ON `(session_id)` WHERE session_id IS NOT NULL

### 8.9 ai_conversations

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 对话 ID |
| user_id | uuid | 用户，FK → users(id) ON DELETE CASCADE |
| plan_id | uuid nullable | 关联规划，FK → trip_plans(id) ON DELETE SET NULL |
| type | enum | auto_plan / edit_assist |
| title | text nullable | 对话标题（自动从首条消息生成） |
| status | enum | active / completed / failed |
| message_count | int | 消息数 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

索引：

- `idx_ai_conversations_user` ON `(user_id, created_at DESC)`
- `idx_ai_conversations_plan` ON `(plan_id)` WHERE plan_id IS NOT NULL

### 8.10 ai_messages

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 消息 ID |
| conversation_id | uuid | 对话 ID，FK → ai_conversations(id) ON DELETE CASCADE |
| role | enum | user / assistant / system |
| content | text | 消息内容 |
| tool_calls | jsonb nullable | AI 发起的 function calling 记录 |
| tool_results | jsonb nullable | function calling 返回结果 |
| proposed_actions | jsonb nullable | AI 提出的待确认操作列表 |
| created_at | timestamptz | 创建时间 |

`proposed_actions` 结构示例：

```json
[
  {
    "action_id": "uuid",
    "type": "add_point",
    "params": {"name": "南翔馒头店", "longitude": 121.49, "latitude": 31.23},
    "description": "在豫园附近添加午饭地点",
    "status": "pending"
  }
]
```

索引：

- `idx_ai_messages_conversation` ON `(conversation_id, created_at)`

### 8.11 mcp_clients

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | MCP Client ID |
| name | text | 客户端名称 |
| client_type | enum | local/remote |
| owner_user_id | uuid nullable | 注册用户，FK → users(id) ON DELETE SET NULL |
| allowed_scopes | text[] | 允许申请的权限范围 |
| status | enum | active/revoked |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

### 8.10 agent_grants

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 授权 ID |
| user_id | uuid | 授权用户，FK → users(id) ON DELETE CASCADE |
| mcp_client_id | uuid | MCP Client，FK → mcp_clients(id) ON DELETE CASCADE |
| scopes | text[] | 已授权权限 |
| plan_ids | uuid[] nullable | 限制授权的规划范围，null 表示全部规划 |
| expires_at | timestamptz | 过期时间 |
| revoked_at | timestamptz nullable | 撤销时间 |
| created_at | timestamptz | 创建时间 |

新增 `plan_ids` 字段支持 per-plan 级别的细粒度授权。Agent 只能操作授权范围内的规划，防止越权。

索引：

- `idx_agent_grants_user` ON `(user_id)` WHERE revoked_at IS NULL
- `idx_agent_grants_client` ON `(mcp_client_id)` WHERE revoked_at IS NULL

## 9. REST API 设计

所有 API 使用 `/api/v1` 前缀。当移动端发布后如需破坏性变更，引入 `/api/v2`，旧版本保留兼容窗口并通过 `Deprecation` 和 `Sunset` 响应头通知客户端。

统一响应格式：

```json
{
  "success": true,
  "data": {},
  "error": null,
  "pagination": null
}
```

错误响应：

```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "PLAN_VERSION_CONFLICT",
    "message": "规划已被更新，请刷新后重试"
  },
  "pagination": null
}
```

分页请求参数（适用于所有列表接口）：

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `page` | int | 1 | 页码，从 1 开始 |
| `page_size` | int | 20 | 每页数量，上限 100 |
| `sort` | string | `created_at` | 排序字段 |
| `order` | string | `desc` | 排序方向：`asc` / `desc` |

分页响应格式：

```json
{
  "pagination": {
    "page": 1,
    "page_size": 20,
    "total": 128,
    "total_pages": 7
  }
}
```

### 9.1 Auth

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/auth/register` | 注册 |
| POST | `/api/v1/auth/login` | 登录 |
| POST | `/api/v1/auth/logout` | 退出 |
| POST | `/api/v1/auth/refresh` | 刷新令牌 |
| GET | `/api/v1/users/me` | 当前用户 |
| PATCH | `/api/v1/users/me` | 更新当前用户资料 |

令牌策略：Access Token 短期有效（15 分钟），通过 `Authorization: Bearer` 头传递。Refresh Token 长期有效（7 天），存储在 HttpOnly Secure SameSite Cookie 中，防止 XSS 窃取。

### 9.2 Plans

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/plans` | 创建规划 |
| GET | `/api/v1/plans` | 我的规划列表 |
| GET | `/api/v1/plans/{plan_id}` | 规划详情 |
| PATCH | `/api/v1/plans/{plan_id}` | 更新规划基础信息（含 visibility 变更） |
| DELETE | `/api/v1/plans/{plan_id}` | 删除规划 |

公开/取消公开通过 `PATCH /api/v1/plans/{plan_id}` 修改 `visibility` 字段完成，不再设独立的 publish/unpublish 端点。当 `visibility` 变更为 `public` 时后端自动填充 `published_at`。

### 9.3 Points

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/plans/{plan_id}/points` | 添加标点 |
| PATCH | `/api/v1/plans/{plan_id}/points/{point_id}` | 更新标点 |
| DELETE | `/api/v1/plans/{plan_id}/points/{point_id}` | 删除标点 |
| PUT | `/api/v1/plans/{plan_id}/point-order` | 重排标点顺序 |

重排请求体：`{ "ordered_point_ids": ["uuid1", "uuid2", ...], "version": 3 }`。服务端校验版本号后批量更新 `sort_order`。

### 9.4 Routes

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/plans/{plan_id}/routes/calculate` | 计算路线 |
| GET | `/api/v1/plans/{plan_id}/routes` | 获取路线 |

路线计算不单独放在 `/api/v1/map`，而是通过规划上下文调用，保证权限和数据一致。

### 9.5 Sharing

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/plans/{plan_id}/members` | 邀请搭子 |
| GET | `/api/v1/plans/{plan_id}/members` | 成员列表 |
| PATCH | `/api/v1/plans/{plan_id}/members/{member_id}` | 修改权限或状态 |
| DELETE | `/api/v1/plans/{plan_id}/members/{member_id}` | 移除成员 |

### 9.6 Public Plans & Reviews

公开规划的读操作在 `/api/v1/public/` 路径下，不需要登录。评分和评论的写操作在 `/api/v1/plans/` 路径下，需要登录。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/public/plans` | 公开规划列表（支持 `city`、`min_days`、`max_days`、`min_score` 筛选，`keyword` 搜索） |
| GET | `/api/v1/public/plans/{plan_id}` | 公开规划详情 |
| GET | `/api/v1/public/plans/{plan_id}/comments` | 评论列表（不需要登录） |
| POST | `/api/v1/plans/{plan_id}/ratings` | 评分（需要登录） |
| PUT | `/api/v1/plans/{plan_id}/ratings` | 更新评分（需要登录） |
| POST | `/api/v1/plans/{plan_id}/comments` | 发表评论（需要登录） |
| DELETE | `/api/v1/plans/{plan_id}/comments/{comment_id}` | 删除自己的评论（需要登录） |

### 9.7 Map Proxy

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/map/places/search` | POI 搜索 |
| GET | `/api/v1/map/geocode` | 地址转经纬度 |
| GET | `/api/v1/map/reverse-geocode` | 经纬度转地址 |

### 9.8 MCP 授权管理

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/mcp/clients` | 注册或创建 MCP Client |
| GET | `/api/v1/mcp/grants` | 查看当前用户的 Agent 授权 |
| POST | `/api/v1/mcp/grants` | 创建 Agent 授权 |
| PATCH | `/api/v1/mcp/grants/{grant_id}` | 更新 Agent 授权（修改 scope 或 plan_ids） |
| DELETE | `/api/v1/mcp/grants/{grant_id}` | 撤销 Agent 授权 |

### 9.9 AI 规划助手

#### 对话式 AI（模式一、二）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/ai/conversations` | 创建新对话（AI 起草或编辑助手） |
| GET | `/api/v1/ai/conversations` | 获取当前用户的对话列表 |
| GET | `/api/v1/ai/conversations/{conversation_id}` | 获取对话历史 |
| POST | `/api/v1/ai/conversations/{conversation_id}/messages` | 发送消息（SSE 流式返回 AI 响应） |
| POST | `/api/v1/ai/conversations/{conversation_id}/actions/{action_id}/confirm` | 确认 AI 提出的操作 |
| POST | `/api/v1/ai/conversations/{conversation_id}/actions/{action_id}/reject` | 拒绝 AI 提出的操作 |
| DELETE | `/api/v1/ai/conversations/{conversation_id}` | 删除对话 |

创建对话时需指定类型和关联规划：

```json
{
  "type": "auto_plan",
  "prompt": "上海三天两晚亲子游，住在外滩附近",
  "plan_id": null
}
```

```json
{
  "type": "edit_assist",
  "prompt": "帮我在豫园和外滩之间加一个午饭地点",
  "plan_id": "uuid-of-current-plan"
}
```

#### 智能建议（模式三）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/ai/suggestions` | 请求智能建议（前端在用户操作后自动触发） |
| POST | `/api/v1/ai/suggestions/{suggestion_id}/accept` | 采用建议 |
| POST | `/api/v1/ai/suggestions/{suggestion_id}/dismiss` | 忽略建议 |

智能建议请求体：

```json
{
  "plan_id": "uuid",
  "trigger": "point_added",
  "context": {
    "last_point_id": "uuid",
    "day_index": 1,
    "current_points_count": 3
  }
}
```

`trigger` 类型：`point_added`、`points_reordered`、`route_calculated`、`day_overloaded`、`gap_detected`。

智能建议响应非流式，直接返回建议列表：

```json
{
  "suggestions": [
    {
      "id": "uuid",
      "type": "recommend_place",
      "title": "附近推荐：南翔馒头店",
      "description": "距豫园步行 3 分钟 · 本帮菜 · 建议停留 60 分钟",
      "action": { "type": "add_point", "params": { "name": "南翔馒头店", "longitude": 121.49, "latitude": 31.23 } },
      "position": { "longitude": 121.49, "latitude": 31.23 }
    }
  ]
}
```

SSE 流式响应事件类型：

| 事件类型 | 说明 |
| --- | --- |
| `message_delta` | AI 文字响应片段（流式输出） |
| `message_done` | 文字响应完成 |
| `action_proposed` | AI 提出操作（添加标点、调整顺序等），等待用户确认 |
| `action_executed` | 操作已执行（用户确认后） |
| `action_rejected` | 操作被用户拒绝 |
| `tool_calling` | AI 正在调用工具（搜索地点、计算路线等），用于展示进度 |
| `error` | 错误 |

## 10. 前端设计

### 10.1 技术栈

推荐：

- React。
- Vite。
- TypeScript。
- TanStack Query 管理服务端状态（规划 CRUD、评论、搜索、路线等所有 API 数据）。
- Zustand 管理编辑器本地状态（当前选中标点、抽屉高度、地图视角、草稿暂存等非持久化状态）。
- React Router。
- 高德地图 JS API 2.0，通过 `@amap/amap-jsapi-loader` 加载，自建 `useAMap` hook 处理初始化、销毁和 resize。

不建议在 MVP 使用过重的 SSR 框架，除非公开规划详情有明确 SEO 目标。前后端分离优先时，SPA 更直接。

### 10.2 页面结构

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| 登录页 | `/login` | 登录/注册（MVP 仅邮箱验证码登录） |
| 我的规划 | `/plans` | 我的规划列表 |
| 新建规划 | `/plans/new` | 创建新规划：手动创建或 AI 帮我规划（两个入口同一页面） |
| 规划编辑页 | `/plans/:id/edit` | 地图最大化 + 底部紧凑行程条（上滑展开完整行程时间线）。顶栏独立 AI 按钮 |
| 规划详情页 | `/plans/:id` | 只读详情 |
| 公开规划 | `/explore` | 公开规划列表（支持关键词搜索） |
| 公开规划详情 | `/explore/:id` | 查看、评分、评价 |
| 共享邀请 | `/invites/:id` | 接受或拒绝搭子邀请 |
| 账号设置 | `/settings` | 用户资料 |

### 10.3 移动端优先布局

规划编辑页移动端布局（地图最大化方案）：

- 顶部：返回、规划标题、设置、保存。顶栏只放编辑操作，不放 AI。
- 中部：地图几乎全屏，占约 80% 屏幕高度。搜索栏浮在地图上方。标点、路线、AI 智能推荐的虚线标记都直接展示在地图上。
- 底部：紧凑行程摘要条，显示当天标点缩略（圆点连线）、标点数、总距离和耗时。上滑展开为完整行程时间线（标点和路线段交替展示，无 tab 切换）。
- AI 入口：右下角悬浮 AI 气泡按钮（位于行程摘要条上方），点击后地图缩小至上半屏，下半屏滑出 AI 对话面板。关闭 AI 面板后气泡归位、地图恢复全屏。
- 添加地点使用全屏搜索面板。
- AI 智能建议（模式三）以虚线脉冲标记显示在地图上，不占用底部空间。

桌面端布局：

- 左侧：行程时间线（标点+路线一体）、AI 输入条。
- 右侧：地图。
- 顶部：导航、AI 按钮和保存状态。

### 10.4 状态处理

前端需要明确处理以下状态：

- 未登录。
- 加载中。
- 保存中。
- 保存成功。
- 保存失败。
- 版本冲突（提示"已被修改请刷新"，不做自动合并）。
- 高德服务失败。
- 无权限。
- 空规划。
- 公开规划无评论。

## 11. 安全设计

### 11.1 输入校验

所有系统边界必须校验：

- REST 请求体。
- Query 参数。
- MCP 工具参数。
- 高德 API 返回数据。
- 评论文本。

校验内容：

- 字段必填。
- 长度限制。
- 坐标范围。
- 枚举值。
- 日期范围。
- 分页上限。
- 标点数量上限。

### 11.2 权限控制

每个规划相关操作都必须检查：

1. 用户是否登录。
2. 用户是否是 owner/editor/viewer。
3. 当前规划是否公开。
4. 操作是否允许该角色执行。
5. 如果来自 MCP，是否在 Agent 授权范围内。

### 11.3 密钥保护

高德 Key 和安全密钥必须放在后端环境变量或密钥管理系统中。

前端地图渲染仍可能需要 Web JS API Key，但安全密钥和 Web 服务调用应通过后端代理处理。生产环境使用代理转发方式，减少密钥明文暴露风险。

### 11.4 限流

需要限流的操作：

- 登录。
- 注册。
- 地点搜索。
- 路线规划。
- MCP 写操作。
- 评论和评分。

限流维度：

- 用户 ID。
- IP。
- MCP Client ID。
- 规划 ID。

### 11.5 MCP 特有风险

MCP 是给 Agent 使用的接口，需要额外防护：

- 禁止任意命令执行。
- 禁止读取本地文件。
- 禁止让工具参数直接拼接到系统命令。
- 对 Agent 发起的大批量操作设置配额。
- 高风险写操作使用 `confirmation_token` 双重确认机制（见 5.7 MCP 写操作确认机制），服务端拒绝没有合法 token 的执行请求。
- 审计日志必须能区分用户手动操作和 Agent 操作，通过 `session_id` 串联同一 Agent 会话的多步操作。

### 11.6 Prompt Injection 防护

Agent 通过 MCP 传入的文本字段（规划标题、描述、标点备注、评论内容等）可能包含恶意指令注入。防护措施：

- 所有 Agent 写入的文本字段在 application 层进行清洗：移除控制字符、截断超长内容、检测已知注入模式。
- Agent 写入的内容在前端展示时标记来源（`created_by_agent = true`），避免被其他用户或 Agent 误当作可信指令。
- 评论内容展示时使用纯文本渲染，禁止 HTML/Markdown 解析，防止 XSS。
- 后端不将用户/Agent 提交的文本拼接到任何系统提示词、数据库查询或命令行参数中。

## 12. 错误处理

后端错误码示例：

| 错误码 | 场景 |
| --- | --- |
| `UNAUTHORIZED` | 未登录 |
| `FORBIDDEN` | 无权限 |
| `VALIDATION_ERROR` | 参数错误 |
| `PLAN_NOT_FOUND` | 规划不存在 |
| `POINT_NOT_FOUND` | 标点不存在 |
| `PLAN_VERSION_CONFLICT` | 乐观锁冲突 |
| `MAP_PROVIDER_ERROR` | 高德服务异常 |
| `MAP_PROVIDER_TIMEOUT` | 高德服务超时 |
| `ROUTE_LIMIT_EXCEEDED` | 标点或路线超出限制 |
| `RATE_LIMITED` | 请求过于频繁 |
| `MCP_AUTH_REQUIRED` | MCP 未授权 |
| `MCP_SCOPE_INSUFFICIENT` | MCP 权限不足 |
| `MCP_PLAN_NOT_IN_GRANT` | 规划不在 Agent 授权范围内 |
| `CONFIRMATION_REQUIRED` | 高风险操作需要确认 |
| `CONFIRMATION_EXPIRED` | 确认令牌已过期 |

前端展示用户友好文案，后端日志保留 request_id、用户 ID、接口路径和错误上下文。

## 13. 测试策略

### 13.1 后端测试

单元测试：

- 权限判断。
- 规划版本冲突。
- 标点排序。
- 评分规则。
- MCP 工具参数校验。

集成测试：

- 创建规划到保存完整流程。
- 添加标点并计算路线。
- 搭子邀请和权限变更。
- 公开规划评分和评论。
- 高德 API 适配层使用 mock server。

安全测试：

- 未登录访问。
- 越权编辑他人规划。
- Agent 越权写入规划。
- 评论 XSS 输入。
- 登录和 MCP 限流。

### 13.2 前端测试

组件测试：

- 标点列表。
- 路线摘要。
- 共享设置。
- 评分和评论组件。

E2E 测试：

- 登录后创建规划。
- 搜索地点并添加标点。
- 生成路线并保存。
- 邀请搭子。
- 查看公开规划并评分评论。

### 13.3 覆盖率目标

核心后端业务模块覆盖率目标 80% 以上。地图渲染类 UI 可用 E2E 和关键组件测试覆盖，不强行追求像素级单测。

## 14. 部署与运维

### 14.1 环境

| 环境 | 用途 |
| --- | --- |
| local | 本地开发 |
| staging | 联调和验收 |
| production | 生产 |

### 14.2 服务

- Web 静态资源部署到 CDN 或对象存储。
- Rust API Server 部署为容器服务。
- Rust MCP Server 可与 API Server 同仓库、同镜像不同启动命令，也可独立部署。
- PostgreSQL 托管数据库。
- MVP 使用进程内缓存（moka），后续按需引入 Redis 托管缓存。

### 14.3 配置

环境变量：

```text
DATABASE_URL=
JWT_SECRET=
AMAP_WEB_KEY=
AMAP_SECURITY_JSCODE=
AMAP_WEB_SERVICE_KEY=
MCP_SERVER_AUTH_SECRET=
RUST_LOG=
```

生产环境不得提交 `.env` 到仓库。

### 14.4 观测

需要记录：

- API 请求耗时。
- 高德 API 调用耗时和失败率。
- 路线规划调用量。
- MCP 工具调用量和失败率。
- 登录失败次数。
- 评分和评论写入量。

推荐：

- tracing 记录结构化日志。
- OpenTelemetry 导出链路追踪。
- Prometheus/Grafana 或云厂商监控。

## 15. 里程碑

### Phase 1：基础后端和账号

- Rust workspace 初始化。
- PostgreSQL schema 和迁移。
- 用户注册登录。
- 规划 CRUD。
- OpenAPI 文档。

### Phase 2：地图和标点

- 高德地图 Web 接入。
- 地点搜索代理。
- 添加、编辑、删除、排序标点。
- 移动端规划编辑页。

### Phase 3：路线和保存

- 路线规划接口。
- 路线展示。
- 保存路线快照。
- 版本冲突处理。

### Phase 4：搭子模式

- 邀请搭子。
- 成员权限。
- 共享规划编辑。
- 审计日志。

### Phase 5：公开规划和评价

- 公开规划列表。
- 规划详情。
- 评分。
- 评论。

### Phase 6：MCP 接口

- MCP Server 初始化。
- 只读工具：搜索地点、查询规划、查询公开规划。
- 写工具：创建规划、添加标点、算路、保存规划。
- MCP 鉴权、限流、审计。

## 16. 风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 高德 API 限额或费用超出 | 地图和路线不可用 | 后端缓存、限流、配额告警 |
| 地图密钥泄露 | 成本和安全风险 | 后端代理、安全密钥不进前端、定期轮换 |
| MCP Agent 误操作 | 用户数据被大量修改 | 用户授权、写操作限流、审计、版本控制、confirmation_token 双重确认 |
| Prompt Injection | Agent 写入的文本被其他 Agent 误当指令 | 文本清洗、来源标记、纯文本渲染 |
| 协作冲突 | 搭子覆盖彼此修改 | MVP 使用乐观锁，后续再做实时协同 |
| Rust 开发成本高 | 初期迭代变慢 | 保持模块简单，先实现 MVP，使用成熟库 |
| 移动端体验不足 | 手机用户流失 | 移动端优先设计，关键流程做 E2E |

## 17. 关键设计决策

1. 后端采用 Rust + Axum，API 和 MCP 通过 trait object 共享 application service。
2. Web 前端采用 React + Vite + TypeScript，保持前后端分离。
3. 高德 Web 服务调用走后端代理，降低密钥暴露风险。高德 Adapter 加熔断降级，防止高德不可用导致全站瘫痪。
4. MCP 作为独立协议适配层，不绕过 REST 后端的权限和业务规则。MCP scope 细粒度划分，支持 per-plan 级别授权。
5. MVP 搭子模式限制为一个搭子、两种角色（owner/editor），viewer 通过公开链接替代。
6. MVP 使用乐观锁处理协作冲突，不做实时多人编辑。冲突时提示刷新，不做自动合并。
7. 地图供应商通过 `MapProvider` 抽象隔离，后续可替换或增加供应商。
8. MVP 不引入 Redis，使用 moka 进程内缓存 + tower-governor 内存限流，后续按 DAU 增长引入。
9. REST API 从首版即使用 `/api/v1` 前缀，为未来版本迁移预留空间。
10. MCP 高风险写操作使用 `confirmation_token` 双重确认机制，服务端和客户端共同保障安全。
11. 内置 AI 规划助手，后端集成 LLM API（Claude），通过 function calling 复用 application service。AI、REST API、MCP 三个入口共享同一套业务逻辑。
12. AI 操作需要用户确认后才生效（`proposed_actions` 机制），AI 不可直接执行删除和权限变更等高风险操作。
13. 前端支持暗色模式，通过 CSS 变量和 `prefers-color-scheme` 媒体查询实现，用户可手动切换。

## 18. 参考资料

- 高德地图 JS API 2.0：https://lbs.amap.com/api/javascript-api-v2
- 高德路径规划 2.0：https://lbs.amap.com/api/webservice/guide/api/newroute
- 高德 JS API 安全密钥使用：https://lbs.amap.com/api/jsapi-v2/guide/abc/prepare
- 高德地点搜索 2.0：https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch
- Model Context Protocol 文档：https://modelcontextprotocol.io/docs/getting-started/intro
- MCP Tools 规范：https://modelcontextprotocol.io/specification/2025-06-18/server/tools
- 官方 Rust MCP SDK：https://github.com/modelcontextprotocol/rust-sdk
- Axum 文档：https://docs.rs/axum/latest/axum/
