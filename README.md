# 品牌统一客服

洗衣品牌的统一客服中心。门店只是收衣点，不单独做客服组织。美团经营宝和抖音来客走本机一台有界面的 Chrome（CDP），企业微信只发值班群，订单只读。

正式依据在 `docs/architecture/`。做到哪一步以 `docs/progress/开发进度.md` 为准。开发约束见 `AGENTS.md`。

## 本地启动

1. 安装 Node ≥ 22、pnpm 10、Docker Desktop。
2. 一键安装（生成 `.env`、起库、迁移、编译共享包；加 `--seed` 写管理员）：

```bash
pnpm install:local
# 或：node scripts/install.mjs --seed
pnpm dev
```

也可手动：复制 `.env.example` 为 `.env` → `pnpm install` → `pnpm db:migrate` → `pnpm db:seed` → `pnpm dev`。密钥和企微 Webhook 只放本机，不进仓库。

`pnpm dev` 会尝试打开 Docker Desktop，拉起 PostgreSQL 与 Redis，再启动 API（3000）、管理端（5173）、AI（3921）、报表（3922）和边端（3920）。

端口被占用时会停下来，不要再开第二套。边端不要启动第二台 Chrome。不要对已附着的调试浏览器调用 `browser.close()`，重启进程时不要用 `taskkill /T`。

## 管理端

浏览器打开 `http://localhost:5173/`。种子管理员邮箱是 `admin@example.com`，密码见本地种子说明或首次 `db:seed` 输出。生产环境必须改掉。

## 边端

1. 管理端「边端」页签发令牌。
2. 本机环境配置 `EDGE_API_BASE` 和 `EDGE_WORKER_TOKEN`。
3. Chrome 用户目录默认在 `D:\aic-edge\chrome-profile`。

自动发送默认关闭。没有两周影子准确率记录前，不要打开自动发送，也不要在美团或抖音页面上点发送。

## 还不能当成可用的

- 订单真实地址、令牌、租户号未配置时，查单返回「订单接口尚未配置」。
- 第 9–11 步平台发送与回传按进度文档先略过。
- 抖音稳定会话标识低于 40% 时以人工为主。

## 生产

完整步骤见 [docs/deploy/完整部署流程.md](docs/deploy/完整部署流程.md)。上线核对见 [docs/deploy/生产部署.md](docs/deploy/生产部署.md)。生产缺必填环境变量时进程拒绝启动。
