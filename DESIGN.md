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

权限模型：

| 权限 | 能力 |
| --- | --- |
| owner | 查看、编辑、删除、共享、公开设置 |
| editor | 查看、编辑标点和路线、保存修改 |
| viewer | 只读查看 |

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

### 5.7 MCP 接口

MCP 服务用于把旅游规划能力暴露给 Agent。MCP 服务不直接绕过业务规则，而是调用后端同一套应用服务。

推荐将 MCP 能力拆成独立进程或独立模块：

- `api-server`：提供 REST/JSON API，服务 Web 和未来移动端。
- `mcp-server`：提供 MCP 工具、资源和提示词，复用业务服务和数据库访问层。
- 两者共享 `domain`、`application`、`infrastructure` 代码。

MCP 工具设计：

| 工具名 | 用途 | 是否写操作 |
| --- | --- | --- |
| `search_places` | 按关键词、城市、经纬度搜索地点 | 否 |
| `geocode_address` | 地址转经纬度 | 否 |
| `reverse_geocode` | 经纬度转地址 | 否 |
| `create_trip_plan` | 创建新规划 | 是 |
| `get_trip_plan` | 获取规划详情 | 否 |
| `list_my_trip_plans` | 获取当前用户的规划列表 | 否 |
| `list_public_trip_plans` | 搜索公开规划 | 否 |
| `add_plan_point` | 给规划添加标点 | 是 |
| `reorder_plan_points` | 调整标点顺序 | 是 |
| `remove_plan_point` | 删除标点 | 是 |
| `calculate_route` | 根据标点和交通方式计算路线 | 是 |
| `save_trip_plan` | 保存规划基础信息和当前版本 | 是 |
| `share_trip_plan` | 邀请搭子共享规划 | 是 |
| `rate_trip_plan` | 给公开规划评分 | 是 |
| `comment_trip_plan` | 给公开规划评价 | 是 |

MCP 资源设计：

| 资源 URI | 说明 |
| --- | --- |
| `trip://plans/{plan_id}` | 单个规划详情 |
| `trip://plans/{plan_id}/points` | 规划标点列表 |
| `trip://plans/{plan_id}/route` | 规划当前路线 |
| `trip://public-plans?city={city}` | 公开规划搜索结果 |

MCP 安全要求：

- MCP 调用必须绑定真实用户身份。
- 写操作必须要求明确用户授权。
- 工具输入必须使用 JSON Schema 校验。
- 所有写操作记录 `actor_type = agent`、`tool_name`、`request_id`、`user_id`。
- 不允许 MCP 工具接收任意系统命令或文件路径。
- 对地图搜索、路线计算、规划写入分别限流，防止 Agent 循环调用导致费用失控。

MCP 传输与授权：

- 本地开发可支持 stdio transport，便于在本机 Agent 客户端中调试。
- 生产环境优先支持 Streamable HTTP，便于部署、鉴权、限流和审计。
- MCP Client 需要先完成用户授权，拿到用户绑定的短期访问令牌。
- 令牌应包含 scope，例如 `plans:read`、`plans:write`、`map:search`、`reviews:write`。
- 高风险写操作需要服务端返回操作摘要，MCP Host 侧提示用户确认后再执行。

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
  Mobile[未来移动端] --> API
  Agent[MCP Host / Agent] --> MCP[MCP Server<br/>Rust RMCP]
  MCP --> App[Application Services]
  API --> App
  App --> Domain[Domain Model]
  App --> DB[(PostgreSQL)]
  App --> Redis[(Redis Cache / Rate Limit)]
  App --> MapProxy[Map Provider Adapter]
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
- 缓存和限流：Redis。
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
| `infrastructure` | PostgreSQL、Redis、高德 API、对象存储、邮件/短信 |
| `api-server` | REST API 路由、鉴权中间件、OpenAPI、错误映射 |
| `mcp-server` | MCP 工具、资源、提示词、Agent 调用鉴权 |
| `migration` | 数据库迁移 |

关键原则：

- API 层和 MCP 层只做协议适配。
- 所有业务判断放到 application/domain。
- 高德 API 封装在 `MapProvider` trait 后面，避免业务层绑定供应商。
- 写操作统一经过权限检查和审计记录。

## 8. 数据模型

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

### 8.2 trip_plans

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 规划 ID |
| owner_id | uuid | 创建者 |
| title | text | 标题 |
| destination_city | text | 目的地城市 |
| start_date | date nullable | 出发日期 |
| end_date | date nullable | 结束日期 |
| days | int nullable | 天数 |
| description | text nullable | 描述 |
| visibility | enum | private/shared/public |
| cover_image_url | text nullable | 封面 |
| version | int | 乐观锁版本 |
| published_at | timestamptz nullable | 公开时间 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |
| deleted_at | timestamptz nullable | 软删除时间 |

### 8.3 plan_points

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 标点 ID |
| plan_id | uuid | 规划 ID |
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
| created_by | uuid | 创建者 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

### 8.4 plan_routes

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 路线 ID |
| plan_id | uuid | 规划 ID |
| day_index | int | 第几天 |
| mode | enum | walking/driving/transit/bicycling |
| provider | text | amap |
| distance_meters | int | 总距离 |
| duration_seconds | int | 预计耗时 |
| polyline | jsonb | 路线折线 |
| steps | jsonb | 分段信息 |
| raw_snapshot | jsonb | 高德返回摘要快照 |
| created_at | timestamptz | 创建时间 |

### 8.5 plan_members

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 成员记录 ID |
| plan_id | uuid | 规划 ID |
| user_id | uuid | 成员用户 |
| role | enum | owner/editor/viewer |
| status | enum | pending/accepted/declined/revoked |
| invited_by | uuid | 邀请人 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

### 8.6 ratings

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 评分 ID |
| plan_id | uuid | 规划 ID |
| user_id | uuid | 评分用户 |
| score | int | 1-5 |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

约束：`unique(plan_id, user_id)`。

### 8.7 comments

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 评论 ID |
| plan_id | uuid | 规划 ID |
| user_id | uuid | 评论用户 |
| content | text | 内容 |
| status | enum | visible/hidden/deleted |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

### 8.8 audit_logs

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 日志 ID |
| actor_user_id | uuid nullable | 操作用户 |
| actor_type | enum | user/agent/admin/system |
| action | text | 操作名 |
| target_type | text | 对象类型 |
| target_id | uuid nullable | 对象 ID |
| request_id | text | 请求 ID |
| metadata | jsonb | 元数据 |
| created_at | timestamptz | 创建时间 |

### 8.9 mcp_clients

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | MCP Client ID |
| name | text | 客户端名称 |
| client_type | enum | local/remote |
| owner_user_id | uuid nullable | 注册用户 |
| allowed_scopes | text[] | 允许申请的权限范围 |
| status | enum | active/revoked |
| created_at | timestamptz | 创建时间 |
| updated_at | timestamptz | 更新时间 |

### 8.10 agent_grants

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | uuid | 授权 ID |
| user_id | uuid | 授权用户 |
| mcp_client_id | uuid | MCP Client |
| scopes | text[] | 已授权权限 |
| expires_at | timestamptz | 过期时间 |
| revoked_at | timestamptz nullable | 撤销时间 |
| created_at | timestamptz | 创建时间 |

## 9. REST API 设计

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

### 9.1 Auth

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | 注册 |
| POST | `/api/auth/login` | 登录 |
| POST | `/api/auth/logout` | 退出 |
| POST | `/api/auth/refresh` | 刷新令牌 |
| GET | `/api/me` | 当前用户 |

### 9.2 Plans

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/plans` | 创建规划 |
| GET | `/api/plans` | 我的规划列表 |
| GET | `/api/plans/{plan_id}` | 规划详情 |
| PATCH | `/api/plans/{plan_id}` | 更新规划基础信息 |
| DELETE | `/api/plans/{plan_id}` | 删除规划 |
| POST | `/api/plans/{plan_id}/publish` | 公开规划 |
| POST | `/api/plans/{plan_id}/unpublish` | 取消公开 |

### 9.3 Points

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/plans/{plan_id}/points` | 添加标点 |
| PATCH | `/api/plans/{plan_id}/points/{point_id}` | 更新标点 |
| DELETE | `/api/plans/{plan_id}/points/{point_id}` | 删除标点 |
| PUT | `/api/plans/{plan_id}/points:reorder` | 重排标点 |

### 9.4 Routes

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/plans/{plan_id}/routes:calculate` | 计算路线 |
| GET | `/api/plans/{plan_id}/routes` | 获取路线 |

### 9.5 Sharing

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/plans/{plan_id}/members` | 邀请搭子 |
| GET | `/api/plans/{plan_id}/members` | 成员列表 |
| PATCH | `/api/plans/{plan_id}/members/{member_id}` | 修改权限或状态 |
| DELETE | `/api/plans/{plan_id}/members/{member_id}` | 移除成员 |

### 9.6 Public Plans

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/public/plans` | 公开规划列表 |
| GET | `/api/public/plans/{plan_id}` | 公开规划详情 |
| POST | `/api/public/plans/{plan_id}/rating` | 评分 |
| POST | `/api/public/plans/{plan_id}/comments` | 评论 |
| GET | `/api/public/plans/{plan_id}/comments` | 评论列表 |

### 9.7 Map Proxy

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/map/places/search` | POI 搜索 |
| GET | `/api/map/geocode` | 地址转经纬度 |
| GET | `/api/map/reverse-geocode` | 经纬度转地址 |

路线规划不单独放在 `/api/map`，而是通过规划上下文中的 `/routes:calculate` 调用，保证权限和数据一致。

### 9.8 MCP 授权管理

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/mcp/clients` | 注册或创建 MCP Client |
| GET | `/api/mcp/grants` | 查看当前用户的 Agent 授权 |
| POST | `/api/mcp/grants` | 创建 Agent 授权 |
| DELETE | `/api/mcp/grants/{grant_id}` | 撤销 Agent 授权 |

## 10. 前端设计

### 10.1 技术栈

推荐：

- React。
- Vite。
- TypeScript。
- TanStack Query 管理服务端状态。
- Zustand 或 React Context 管理轻量 UI 状态。
- React Router。
- 高德地图 JS API 2.0。

不建议在 MVP 使用过重的 SSR 框架，除非公开规划详情有明确 SEO 目标。前后端分离优先时，SPA 更直接。

### 10.2 页面结构

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| 登录页 | `/login` | 登录/注册 |
| 我的规划 | `/plans` | 我的规划列表 |
| 规划编辑页 | `/plans/:id/edit` | 地图、标点、路线、保存 |
| 规划详情页 | `/plans/:id` | 只读详情 |
| 公开规划 | `/explore` | 公开规划列表 |
| 公开规划详情 | `/explore/:id` | 查看、评分、评价 |
| 共享邀请 | `/invites/:id` | 接受或拒绝搭子邀请 |
| 账号设置 | `/settings` | 用户资料 |

### 10.3 移动端优先布局

规划编辑页移动端布局：

- 顶部：标题、保存、分享。
- 中部：地图，默认占主要区域。
- 底部：可拖拽抽屉，展示标点列表、路线摘要、操作按钮。
- 添加地点使用全屏搜索面板。
- 评分和评论使用底部弹层。

桌面端布局：

- 左侧：标点、路线、详情表单。
- 右侧：地图。
- 顶部：导航和保存状态。

### 10.4 状态处理

前端需要明确处理以下状态：

- 未登录。
- 加载中。
- 保存中。
- 保存成功。
- 保存失败。
- 版本冲突。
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
- 写操作返回清晰的待确认摘要，客户端侧应提示用户确认。
- 审计日志必须能区分用户手动操作和 Agent 操作。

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
| `ROUTE_LIMIT_EXCEEDED` | 标点或路线超出限制 |
| `RATE_LIMITED` | 请求过于频繁 |
| `MCP_AUTH_REQUIRED` | MCP 未授权 |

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
- Redis 托管缓存。

### 14.3 配置

环境变量：

```text
DATABASE_URL=
REDIS_URL=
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
| MCP Agent 误操作 | 用户数据被大量修改 | 用户授权、写操作限流、审计、版本控制 |
| 协作冲突 | 搭子覆盖彼此修改 | MVP 使用乐观锁，后续再做实时协同 |
| Rust 开发成本高 | 初期迭代变慢 | 保持模块简单，先实现 MVP，使用成熟库 |
| 移动端体验不足 | 手机用户流失 | 移动端优先设计，关键流程做 E2E |

## 17. 关键设计决策

1. 后端采用 Rust + Axum，API 和 MCP 共享业务服务。
2. Web 前端采用 React + Vite + TypeScript，保持前后端分离。
3. 高德 Web 服务调用走后端代理，降低密钥暴露风险。
4. MCP 作为独立协议适配层，不绕过 REST 后端的权限和业务规则。
5. MVP 搭子模式限制为一个搭子，先解决核心共享场景。
6. MVP 使用乐观锁处理协作冲突，不做实时多人编辑。
7. 地图供应商通过 `MapProvider` 抽象隔离，后续可替换或增加供应商。

## 18. 参考资料

- 高德地图 JS API 2.0：https://lbs.amap.com/api/javascript-api-v2
- 高德路径规划 2.0：https://lbs.amap.com/api/webservice/guide/api/newroute
- 高德 JS API 安全密钥使用：https://lbs.amap.com/api/jsapi-v2/guide/abc/prepare
- 高德地点搜索 2.0：https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch
- Model Context Protocol 文档：https://modelcontextprotocol.io/docs/getting-started/intro
- MCP Tools 规范：https://modelcontextprotocol.io/specification/2025-06-18/server/tools
- 官方 Rust MCP SDK：https://github.com/modelcontextprotocol/rust-sdk
- Axum 文档：https://docs.rs/axum/latest/axum/
