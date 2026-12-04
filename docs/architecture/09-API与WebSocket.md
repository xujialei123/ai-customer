# 27. API 设计

基础路径 `/api/v1`。除登录、健康检查和 Worker 注册外，都要带 `Authorization: Bearer <access_token>`。Worker 使用 `Authorization: Bearer <worker_token>`，只能访问 `/api/v1/rpa/*`。

统一响应：

```json
{ "data": {}, "error": null, "trace_id": "..." }
```

失败：

```json
{ "data": null, "error": { "code": "conversation_mode_conflict", "message": "会话已不是可回复状态" }, "trace_id": "..." }
```

列表响应包含 `items`、`next_cursor`。时间用 ISO 8601。写接口支持 `Idempotency-Key` 头；人工发消息以该头作为 `client_msg_uuid`。

权限写的是权限点。没有列出查询参数的 GET 默认支持无过滤。

## 27.1 认证与用户

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/auth/login` | 公开 | 邮箱和密码。返回 access 2 小时、refresh 14 天 |
| POST | `/auth/refresh` | 持有 refresh | 轮换 refresh |
| POST | `/auth/logout` | 登录 | 作废当前 refresh |
| GET | `/me` | 登录 | 用户、角色、权限点 |
| GET | `/users` | `user.read` | 查询参数 `status`、`role` |
| POST | `/users` | `user.write` | body：name、email、role_codes |
| PATCH | `/users/{id}` | `user.write` | 改角色和状态。不能禁用自己 |
| POST | `/users/{id}/reset-password` | `user.write` | 返回一次性临时密码，只显示一次 |

登录失败超过 5 次锁定 15 分钟。密码只存哈希。

## 27.2 品牌、门店、业务人员、商品映射

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/brand` | 登录 | 当前品牌 |
| GET | `/stores` | `store.read` | 参数 `q`、`status`、`region` |
| POST | `/stores` | `store.write` | 第 19 章字段 |
| PATCH | `/stores/{id}` | `store.write` | 停用改 status，不物理删除 |
| GET | `/stores/{id}` | `store.read` | 含已审核商品数量、最近关联订单数 |
| GET | `/sales-staff` | `store.read` | 列表 |
| POST | `/sales-staff` | `store.write` | 新建 |
| PATCH | `/sales-staff/{id}` | `store.write` | 更新 |
| GET | `/platform-products` | `product.read` | 参数平台、账号、审核状态 |
| POST | `/platform-products` | `product.write` | 新建草稿映射 |
| POST | `/platform-products/{id}/approve` | `product.approve` | 审核通过后才参与绑定 |

## 27.3 平台账号

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/platform-accounts` | `channel.read` | 含自动化状态、绑定 Worker、最后心跳 |
| POST | `/platform-accounts` | `channel.write` | 登记账号。不接收平台密码 |
| PATCH | `/platform-accounts/{id}` | `channel.write` | 改显示名、提示门店、绑定 Worker |
| POST | `/platform-accounts/{id}/pause` | `channel.operate` | 人工暂停自动化 |
| POST | `/platform-accounts/{id}/resume` | `rpa.account.recover` | 从 risk_hold 恢复，必须填原因 |

## 27.4 客户

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/customers` | `customer.read` | 参数 q（编号、昵称）、tag、platform |
| GET | `/customers/{id}` | `customer.read` | 身份、标签、备注、最近会话。手机号脱敏 |
| POST | `/customers/{id}/phone-reveal` | `customer.phone.reveal` | 返回完整号并写审计 |
| POST | `/customers/{id}/notes` | `customer.note` | body：text |
| POST | `/customers/{id}/tags` | `customer.tag` | body：tag_id |
| DELETE | `/customers/{id}/tags/{tagId}` | `customer.tag` | 移除标签 |
| POST | `/customers/{id}/block` | `customer.block` | 主管。之后强制人工 |
| POST | `/customer-merges` | `customer.merge` | body：from_id、to_id、evidence_type、evidence_ref |
| POST | `/customer-merges/{id}/revert` | `customer.merge` | 撤销 |

## 27.5 会话与消息

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/conversations` | `conversation.read` | 参数 scope、mode、platform、tag、assignee、cursor |
| GET | `/conversations/{id}` | `conversation.read` | 会话详情和客户摘要 |
| GET | `/conversations/{id}/messages` | `conversation.read` | 游标分页，默认最新 50 条 |
| POST | `/conversations/{id}/messages` | `conversation.reply` | 人工发送。头 `Idempotency-Key` 必填。body：text 或 attachment_id |
| POST | `/conversations/{id}/read` | `conversation.read` | 清除当前客服未回复提醒 |
| POST | `/conversations/{id}/takeover` | `conversation.takeover` | 手动转入待人工 |
| POST | `/conversations/{id}/return-to-ai` | `conversation.return_ai` | 仅当前处理人或主管，且任务同步完成 |
| POST | `/conversations/{id}/close` | `conversation.close` | body：resolution |
| POST | `/conversations/{id}/transfer` | `conversation.transfer` | body：to_user_id |
| POST | `/conversations/{id}/store-binding` | `conversation.bind_store` | body：store_id。来源记 manual |
| POST | `/conversations/{id}/tags` | `conversation.tag` | body：tag |

发送接口在模式冲突时返回 409 `conversation_mode_conflict`。重复幂等键返回 200 和同一条消息。

## 27.6 AI、模型、Prompt

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/ai/runs` | `ai.read` | 按会话、状态、时间过滤 |
| GET | `/ai/runs/{id}` | `ai.read` | 含工具、审核、引用。无密钥 |
| POST | `/conversations/{id}/suggestions` | `conversation.reply` | 生成人工建议，不发送 |
| GET | `/llm/providers` | `ai.config` | 密钥打码 |
| POST | `/llm/providers` | `ai.config` | 新建供应商 |
| PATCH | `/llm/providers/{id}` | `ai.config` | 更新地址或密钥 |
| GET | `/llm/models` | `ai.config` | 列表 |
| POST | `/llm/models` | `ai.config` | 新建 |
| POST | `/llm/models/{id}/set-default` | `ai.config` | 切换默认 |
| GET | `/prompts` | `prompt.read` | 按用途看版本 |
| POST | `/prompts` | `prompt.write` | 新建草稿 |
| POST | `/prompts/{id}/publish` | `prompt.publish` | 发布 |

## 27.7 知识库

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/knowledge/documents` | `knowledge.read` | 列表 |
| POST | `/knowledge/documents` | `knowledge.write` | 上传，multipart |
| GET | `/knowledge/documents/{id}` | `knowledge.read` | 版本和解析状态 |
| POST | `/knowledge/documents/{id}/reparse` | `knowledge.write` | 重新解析 |
| PATCH | `/knowledge/versions/{id}` | `knowledge.write` | 改草稿正文、有效期、切片 |
| POST | `/knowledge/versions/{id}/publish` | `knowledge.publish` | 发布。作者与发布人不能相同，超级管理员例外并审计 |
| POST | `/knowledge/versions/{id}/offline` | `knowledge.publish` | 下线 |
| POST | `/knowledge/search-test` | `knowledge.read` | 检索测试，不产生会话 |
| GET | `/knowledge/misses` | `knowledge.read` | 未命中聚类，参数日期 |
| GET | `/knowledge/query-logs` | `knowledge.read` | 检索日志 |

## 27.8 订单

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/orders/search` | `order.read` | body：conversation_id 加一种查询键。返回快照列表或错误码 |
| GET | `/orders/snapshots/{id}` | `order.read` | 快照详情 |
| GET | `/conversations/{id}/orders` | `order.read` | 该会话已关联快照 |

订单模块没有更新和删除接口。

## 27.9 接管与客服状态

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/takeovers` | `takeover.read` | 队列 |
| POST | `/takeovers/{id}/claim` | `takeover.claim` | 认领 |
| POST | `/takeovers/{id}/complete` | `takeover.complete` | body：completion_action |
| POST | `/takeovers/{id}/cancel` | `takeover.cancel` | 主管驳回 |
| POST | `/agent/presence` | `conversation.reply` | body：online、busy 或 offline |
| GET | `/agents` | `agent.read` | 团队、状态、当前处理数 |
| PATCH | `/agents/{userId}` | `agent.write` | 改团队和最大并发 |

| POST | `/files/presign` | `conversation.reply` | body：用途、mime、字节数。返回短时上传地址 |
| POST | `/files/{id}/complete` | `conversation.reply` | 校验类型和大小后返回 `attachment_id`。图片限 jpg/png/webp，5MB |
| POST | `/auth/ws-ticket` | 登录 | 用访问令牌换 30 秒一次性票据。WebSocket 只用票据，用过即废 |

发送消息的 body 可以带 `attachment_ids`。平台页面没有稳定的发图控件时，接口返回 `attachment_not_supported`，工作台提示改在原页面发送。

## 27.10 RPA

Worker 调用：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/rpa/workers/register` | 用一次性令牌换凭证 |
| POST | `/rpa/workers/heartbeat` | 心跳 |
| POST | `/rpa/ingress/messages` | 批量入站 |
| GET | `/rpa/tasks/pull` | 断线补偿拉取 |
| POST | `/rpa/tasks/{id}/lease` | 长连接未使用时的领取 |
| POST | `/rpa/tasks/{id}/ack` | body：result=sent/not_sent/uncertain，平台消息 ID，错误码 |
| POST | `/rpa/screenshots` | 上传截图元数据，文件走对象存储签名 |

管理端：

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/rpa/workers` | `rpa.read` | 列表与资源 |
| POST | `/rpa/workers` | `rpa.write` | 创建并签发注册令牌 |
| POST | `/rpa/workers/{id}/upgrade` | `rpa.write` | 设置目标版本 |
| POST | `/rpa/workers/{id}/disable` | `rpa.write` | 吊销 |
| GET | `/rpa/tasks` | `rpa.read` | 按账号和状态 |
| POST | `/rpa/tasks/{id}/cancel` | `rpa.operate` | 取消 pending 任务 |

## 27.11 报表

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/reports/daily` | `report.read` | 参数 date。返回口径版本和全部指标 |
| GET | `/reports/platforms` | `report.read` | 参数 from、to |
| GET | `/reports/stores` | `report.read` | 含未归属 |
| GET | `/reports/agents` | `report.read` | 绩效 |
| GET | `/reports/ai` | `report.read` | AI 与模型 |
| GET | `/reports/topics` | `report.read` | 问题分类 |
| POST | `/reports/exports` | `report.export` | body：date、format=xlsx/csv/pdf。异步，返回导出任务 |
| GET | `/reports/exports/{id}` | `report.export` | 完成后给签名下载地址 |
| POST | `/reports/rebuilds` | `report.rebuild` | body：date |
| GET | `/reports/daily-documents` | `report.read` | 已生成日报 |

查询实时看板使用 `GET /reports/today/live`，响应里标明 `source=live_reconciled` 和最近一次对齐时间。

## 27.12 通知、监控、配置、审计

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/notifications` | 登录 | 当前用户站内通知 |
| POST | `/notifications/{id}/read` | 登录 | 已读 |
| GET | `/incidents` | `incident.read` | 过滤等级和状态 |
| GET | `/incidents/{id}` | `incident.read` | 含时间线 |
| POST | `/incidents/{id}/updates` | `incident.write` | 处理记录 |
| POST | `/incidents/{id}/resolve` | `incident.write` | 关闭 |
| GET | `/monitor/overview` | `monitor.read` | 各依赖当前状态 |
| GET | `/audit-logs` | `audit.read` | 过滤人和对象 |
| GET | `/configs` | `config.read` | 非密钥配置 |
| PUT | `/configs/{key}` | `config.write` | 更新 |
| GET | `/rules` | `rule.read` | 版本 |
| POST | `/rules` | `rule.write` | 草稿 |
| POST | `/rules/{id}/publish` | `rule.publish` | 发布，先跑样例回归 |

健康检查：`GET /health` 返回 API 自身、数据库和 Redis 是否可达，不返回内部地址。

# 28. WebSocket 设计

工作台连接 `wss://{host}/ws?ticket=`。票据由 `POST /auth/ws-ticket` 换取，30 秒内有效，校验后立即作废。访问日志里不出现访问令牌。断线后重新换票再连。

边端连接 `wss://{host}/ws/edge`，请求头带边端凭证。服务端把待发送任务推到对应账号。25 秒一次心跳。断线后边端改走拉取接口，同一任务不会推送和拉取各执行一次。

连接后服务端按用户权限加入房间：`user:{id}`、`queue:takeover`（有接管权限）、`monitor`（有监控权限）。

客户端消息只有：`presence.ping`。业务写入不走 WebSocket。

服务端事件：

| 事件 | 接收人 | 载荷 |
| --- | --- | --- |
| conversation.upserted | 有会话读权限且在该队列范围 | 会话列表项 |
| message.created | 正在查看该会话的用户，以及队列 | 消息 DTO，不含 raw_payload |
| message.delivery_updated | 同上 | 消息 ID 和状态 |
| takeover.updated | 队列和当事人 | 任务摘要 |
| agent.presence | 主管 | 客服状态 |
| notification.created | 目标用户 | 站内通知 |
| account.status_changed | 工作台和监控 | 账号 ID 和状态 |
| incident.opened | 监控权限 | 异常摘要 |

断线重连后，客户端用最后收到的时间调用 `GET /conversations?updated_since=` 和当前打开会话的消息增量，不依赖重放全部 WS 事件。

服务端每 25 秒发送 ping。60 秒没有 pong 则断开，并开始计算客服离线。
