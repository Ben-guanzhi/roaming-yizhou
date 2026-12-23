# 漫游宜州 · 单容器全栈镜像（前端静态 + Go API）
# 构建：docker build -t roaming-yizhou .
# 运行：见 docker-compose.yml

# ---- 1. 前端构建 ----
FROM node:22-alpine AS web
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

# ---- 2. Go 后端构建（纯 Go SQLite，无需 cgo）----
FROM golang:1.27-alpine AS server
WORKDIR /srv
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

# ---- 3. 运行时 ----
FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 app
WORKDIR /app
COPY --from=server /out/server /app/server
COPY --from=web /web/dist /app/static
RUN mkdir -p /data && chown app:app /data
ENV STATIC_DIR=/app/static \
    DB_PATH=/data/roaming.db \
    PORT=:8080
USER app
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/api/v1/health || exit 1
ENTRYPOINT ["/app/server"]