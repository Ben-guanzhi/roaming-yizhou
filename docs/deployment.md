# 部署加固指南（WP4）

> 服务默认仅绑 `127.0.0.1`（`PORT=:8080`），对外暴露必须经反向代理终结 HTTPS。
> 所有安全约束（C8/C9/C14）保持不变：scrypt 参数、version 条件写、CORS 不写 `*`、TRUSTED_PROXIES 语义。

---

## 1. 限流持久化：三选一对比

当前实现：进程内固定窗口（`server/internal/api/api.go` `rateLimiter`），重启清零。

| 方案 | 优点 | 缺点 | 适用场景 | 推荐 |
|---|---|---|---|---|
| **SQLite 表**（`rate_limits` 表，按 IP+窗口计数） | 复用现有 SQLite 连接（WAL、SetMaxOpenConns(1)），无新依赖，重启不丢失 | 单写锁可能成为热点；需 TTL 清理协程 | 单实例/小规模 | **推荐（最小改动）** |
| **文件**（JSON/CSV 追加写） | 零依赖，可读 | 并发写需 flock；无事务；大文件性能差；清理复杂 | 单实例、低并发 | 不推荐 |
| **Redis** | 分布式、原子 incr/expire、天然 TTL | 新增运行时依赖（C12 违反），需运维 Redis；单实例场景过度设计 | 多实例/集群 | 仅多实例时考虑 |

**推荐方案（A：最小改动）**：在现有 SQLite 库新增 `rate_limits(ip TEXT, window TEXT, count INTEGER, PRIMARY KEY(ip, window))` 表；限流器 `allow()` 改为 UPSERT + 条件检查；GC 改为 `DELETE FROM rate_limits WHERE window < ?`。保持 `clientIP()` + `TRUSTED_PROXIES` 语义不变（C14）。

**迁移步骤**：
1. `store.go` 的 `migrate()` 追加 `CREATE TABLE IF NOT EXISTS rate_limits (...)`（ignore duplicate column 风格，幂等）。
2. `api.go` 的 `rateLimiter` 改为调用 `store.IncrRateLimit(ip, window)`；保留进程内 fallback（SQLite 不可用时降级）。
3. 回滚：删除表 + 恢复进程内 `rateLimiter`（git revert 单提交）。

---

## 2. 令牌存储：HttpOnly Cookie vs Bearer

### 现状
- 前端：令牌存 `localStorage`（`roaming-yizhou/account/v1`），请求头 `Authorization: Bearer <token>`。
- 后端：令牌仅存 SHA-256 哈希（`sessions.token_hash`），scrypt 密码，恒定时间比较（C9）。

### HttpOnly Cookie 方案评估

| 维度 | 现状（Bearer + localStorage） | HttpOnly Cookie |
|---|---|---|---|
| XSS 窃取令牌 | 易（JS 可读 localStorage） | 不可（HttpOnly） |
| CSRF | 无（需手动附 Bearer） | 需 CSRF token（SameSite + double-submit 或 synchronizer token） |
| 跨域部署 | 简单（CORS + Bearer） | 需 `credentials: include` + CORS `Access-Control-Allow-Credentials` + `Access-Control-Allow-Origin` 非通配 |
| 旧客户端兼容 | — | 需过渡期同时支持两种方式 |

**代价**：CSRF 防护增加复杂度（double-submit cookie 或 synchronizer token），CORS 配置更严格（不能用 `*`，C14 已禁止），前端 `fetch` 需 `credentials: 'include'`。

**推荐（B：结构化重构，代价较高）**：仅在团队确认 XSS 风险优先于 CSRF 复杂度时实施。过渡方案：
1. 后端 `/auth/login` 同时返回 JSON `token`（旧客户端）并 Set-Cookie `session=...; HttpOnly; Secure; SameSite=Strict`（新客户端）。
2. `/auth/me`、`/progress` 同时接受 Bearer 和 Cookie（Cookie 优先）。
3. 前端逐步迁移到 Cookie（移除 localStorage 令牌），旧版本客户端仍可用 Bearer。
4. 过渡期结束后移除 Bearer 支持（需版本号 bump）。

**C9 约束**：无论存储方式，scrypt 参数、令牌哈希存储、恒定时间比较不变。

---

## 3. 部署拓扑与 CORS / TRUSTED_PROXIES 配置

### 三种拓扑

#### 拓扑 A：直连（开发/单机）
```
浏览器 → Go 服务 (:8080, 127.0.0.1)
```
```bash
PORT=:8080
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
TRUSTED_PROXIES=          # 空：不信任任何代理，用 RemoteAddr
```

#### 拓扑 B：单层反代（生产推荐：Caddy/Nginx）
```
浏览器 → Caddy (HTTPS, 443) → Go 服务 (:8080, 127.0.0.1)
```
```bash
PORT=:8080
CORS_ORIGINS=https://example.com
TRUSTED_PROXIES=127.0.0.1,::1   # 仅信任本机反代
STATIC_DIR=/app/static             # Go 直接托管 SPA
```
Caddy 配置（Caddyfile.example）：
```
example.com {
    reverse_proxy 127.0.0.1:8080
    encode gzip
}
```

#### 拓扑 C：多级代理（CDN/Cloudflare → Nginx → Go）
```
浏览器 → Cloudflare → Nginx → Go 服务 (:8080)
```
```bash
PORT=:8080
CORS_ORIGINS=https://example.com
TRUSTED_PROXIES=127.0.0.1,::1,10.0.0.0/8   # 信任所有代理层（CIDR）
```
**注意**：多级代理时，`clientIP()` 从右向左跳过可信代理取第一个不可信 IP（防左侧伪造），符合 C14。

### CORS_ORIGINS 说明
- 未设置：默认 `http://localhost:5173,http://127.0.0.1:5173`（开发）。
- 显式设为空：`CORS_ORIGINS=` → 返回空切片（同源部署，无跨域）。
- 生产：必须设为具体域名，**禁止 `*`**（C14）。

### TRUSTED_PROXIES 说明
- 仅当直连方 `RemoteAddr` 落在信任列表内，才采信 `X-Forwarded-For`。
- 不可信直连一律用 `RemoteAddr`，防伪造 XFF 绕过限流。
- 支持 IP 和 CIDR（逗号分隔）。

---

## 4. 仓库卫生

### .gitignore 补丁

已添加 `release/` 到 `.gitignore`（防止 release/ 下的 db/exe/static 被误入库）。

完整补丁：

```diff
 node_modules/
 dist/
+release/
 *.local
 .DS_Store
 server/data/
 server/server
 *.db
 *.db-wal
 *.db-shm
 server/**/data/
```

### 已跟踪文件清理命令（不删用户数据）

如果 `release/` 下的文件曾经被 git 跟踪，用以下命令清理（仅取消跟踪，不删除本地文件）：

```bash
# 查看已跟踪的 release 文件
git ls-files release/

# 取消跟踪（保留本地文件）
git rm --cached -r release/

# 提交
git commit -m "chore: stop tracking release/ artifacts"
```

**注意**：`server/data/roaming.db*` 已被 `.gitignore` 忽略，但 `release/roaming-yizhou/data/roaming.db*` 之前可能未被覆盖（`*.db` 规则应已覆盖，但为保险起见明确添加 `release/`）。

### release/ 目录内容说明
- `release/roaming-yizhou/data/`：运行时 SQLite 数据（含真实 roaming.db），**不应入库**。
- `release/roaming-yizhou-server.exe`：Go 编译产物，**不应入库**（应通过 CI/Docker 构建）。
- `release/roaming-yizhou/static/`：前端构建产物，**不应入库**（应通过 `npm run build` 生成）。

---

## 5. Go 1.27 工具链钉死

### CI（.github/workflows/ci.yml）

```yaml
- uses: actions/setup-go@v5
  with:
    go-version: '1.27.1'   # 钉死小版本，避免 1.27.x 自动升级
    check-latest: false
```

### Dockerfile

```dockerfile
FROM golang:1.27.1-alpine AS build
# ...
```

### 回退方案

如果 Go 1.27.1 不可用（如 CI 镜像未更新），回退到 1.27.0：
1. 修改 CI `go-version: '1.27.0'` 和 Dockerfile `golang:1.27.0-alpine`。
2. 本地开发者用 `goenv` 或 `asdf` 钉死 `1.27.0`。
3. `go.mod` 的 `go 1.27.1` 声明可放宽为 `go 1.27.0`（最低版本声明）。

### 验证命令

```bash
cd server && go version && go vet ./... && go test ./...
```

---

## 7. Windows 发行包构建（release/）

`release/` 已加到 `.gitignore`（不入库），但需要给使用者提供可运行的包：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1
```

脚本依次：`npm run build` → `go build`（Windows amd64）→ 复制 `dist` 到 `static/` → 生成 `start.bat`（设 `STATIC_DIR=static`、`DB_PATH=data/roaming.db`、同源 CORS 空）→ 打包 `release/roaming-yizhou-win64.zip`，并清除包内 `roaming.db*`（首次启动由服务端自动创建，不含测试数据）。

验证：解压后双击 `start.bat`，打开 http://127.0.0.1:8080；或 `STATIC_DIR=static DB_PATH=data/roaming.db ./roaming-yizhou-server.exe` 后访问 `/api/v1/health` 与 `/`。

## 6. 部署检查清单

- [ ] `CORS_ORIGINS` 设为具体域名（非 `*`）
- [ ] `TRUSTED_PROXIES` 设为反代 IP/CIDR（直连时留空）
- [ ] `STATIC_DIR` 指向前端构建产物（如需 Go 托管 SPA）
- [ ] Docker compose 仅绑 `127.0.0.1:8080`
- [ ] Caddy/Nginx 终结 HTTPS
- [ ] `release/` 已加入 `.gitignore`
- [ ] Go 版本钉死（CI + Dockerfile）
- [ ] `go test ./...` 全过
- [ ] `npm run build` 成功，dist 体积已记录
