# 漫游宜州 · 账号与云存档

面向《漫游宜州》的账号系统：注册/登录、每账号独立云存档、跨设备合并。
纯本地离线模式仍可用（未登录时进度只存 localStorage）。

## 架构

```
浏览器 (Vite 前端)
  ├─ 未登录：进度 → localStorage（现有行为不变）
  └─ 已登录：进度 → 本地 + 异步推送云端（冲突自动合并）
        │  HTTPS/HTTP
        ▼
Go 服务（server/，SQLite 单文件）
  ├─ /api/v1/auth/*   注册 / 登录 / 登出 / me
  ├─ /api/v1/progress  云存档读写（带时间戳冲突检测）
  └─ DELETE /api/v1/account  注销（级联删除会话与存档）
```

- 认证：用户名 + 密码；密码 scrypt 哈希（参数随哈希存储）；令牌为 32 字节随机数，**数据库只存 SHA-256**，支持登出/注销即时失效。
- 数据库：SQLite（`modernc.org/sqlite`，纯 Go 免 cgo），WAL 模式，单文件可备份。
- 部署：单容器（Go 二进制 + 前端 dist 静态托管），`docker-compose.yml` 一条命令起；TLS 由 Caddy 终结。

## 本地开发

需两个终端：

```bash
# 1) 后端（127.0.0.1:8080）
cd server
go run ./cmd/server

# 2) 前端（:5173）
npm run dev
```

后端环境变量（均有默认值，可全部不填）：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `127.0.0.1:8080` | 监听地址（仅本机；容器/跨机反代显式覆盖） |
| `DB_PATH` | `data/roaming.db` | SQLite 文件（相对 `server/` 启动目录；容器内由 `DB_PATH=/data/roaming.db` 覆盖） |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | 跨域白名单；同源部署设为空 |
| `TOKEN_TTL_HOURS` | `720` | 登录有效期 |
| `MIN_PASSWORD_LEN` | `6` | 密码最小长度 |
| `STATIC_DIR` | 空 | 设置后托管前端 dist（生产用） |
| `TRUSTED_PROXIES` | 空 | 可信反向代理 CIDR/IP 列表；仅这些直连方的 `X-Forwarded-For` 被采信（从右向左取首个不可信 IP） |

## 部署（VPS / 云）

```bash
docker compose up -d --build      # 构建并启动（:8080）
```

- 数据持久化在 named volume `roaming-data`（挂载 `/data/roaming.db`）。
- 绑定域名：复制 `Caddyfile.example` 为 `Caddyfile`，填域名后由 Caddy 自动签发 HTTPS 并反代 `127.0.0.1:8080`。
- 前端构建时若为独立域名/API，设置 `VITE_API_BASE` 后重新 `npm run build`；同源部署保持默认即可（`core/cloud.ts`：生产构建默认相对路径，开发默认 `http://localhost:8080`）。

## 安全清单

- 密码 scrypt（N=32768, r=8, p=1）+ 随机盐；数据库不存明文。
- 令牌只存哈希；登出/注销立即失效；改密会话失效由删会话保证。
- 登录/注册按 IP 限流（默认 10 次/分钟），存档写入按用户限流（120 次/分钟），
  注销密码再认证按用户限流（5 次/分钟，防令牌泄露后暴力猜密码）；SQLite `rate_hits` 表滑动日志窗口持久化（重启不丢失、无窗口边界 2× 突发）。
- SQL 全部参数化；CORS 白名单；JSON 请求体未知字段/尾随内容拒绝、请求体超限 413；存档上限 1MB。
- 云存档写冲突保护：已有存档必须携带匹配的 `baseVersion`，`-1`/缺省不能覆盖已有存档（409 返回服务端当前版本）。
- 生产必须 HTTPS（Caddy/Nginx 终结）；`DELETE /account` 前端二次确认。

## API 一览

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/auth/register` | `{username,password}` → `{token,user}` |
| POST | `/api/v1/auth/login` | 同上 |
| POST | `/api/v1/auth/logout` | 需 Bearer；作废当前令牌 |
| GET | `/api/v1/auth/me` | 当前用户 |
| GET | `/api/v1/progress` | 云存档（无则 404） |
| PUT | `/api/v1/progress` | `{data,baseVersion?}`；无存档时 `baseVersion` 须为 `-1`，已有存档须等于当前版本，否则 409 + 服务端当前数据/版本 |
| DELETE | `/api/v1/account` | 注销账号（需密码再认证；按用户限流 5 次/分钟） |

## 测试

```bash
cd server && go test ./...     # auth / store / api（httptest 端到端）
npm test                       # 含云合并策略（tests/cloud.test.ts）
```