// Package api：HTTP 路由与处理器（标准库 net/http，Go 1.22+ 方法路由）。
package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"roamingyizhou/server/internal/config"
	"roamingyizhou/server/internal/store"
)

type Server struct {
	cfg config.Config
	st  *store.Store
	mux *http.ServeMux
	rl  *rateLimiter
	prl *rateLimiter
	drl *rateLimiter
}

// contentSecurityPolicy：与 Caddyfile.example 同口径——脚本仅同源（无内联脚本/eval）、
// 样式允许内联（缩略图用 style 属性）、连接仅同源（生产 API_BASE 默认相对路径）。
// Go 直连部署（README 的 Windows 裸跑路径，不经 Caddy）也必须带同样防护。
const contentSecurityPolicy = "default-src 'self'; base-uri 'self'; object-src 'none'; " +
	"frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'self'"

func New(cfg config.Config, st *store.Store) *Server {
	s := &Server{
		cfg: cfg, st: st, mux: http.NewServeMux(),
		rl:  newRateLimiter(st, "auth", 10, time.Minute),
		prl: newRateLimiter(st, "progress", 120, time.Minute),
		drl: newRateLimiter(st, "delete", 5, time.Minute),
	}
	s.routes()
	return s
}

// Close 停止后台清理协程（测试/优雅关闭用）。
func (s *Server) Close() {
	s.rl.stop()
	s.prl.stop()
	s.drl.stop()
}

// Handler 包装路由：恢复 panic + CORS。
func (s *Server) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 安全头下沉到服务本体：直连 127.0.0.1:8080（不经 Caddy）同样生效；
		// Caddy 部署下 header 指令覆盖为同值，HSTS 仍由 Caddy 单独下发（仅 TLS 有意义）。
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		w.Header().Set("Content-Security-Policy", contentSecurityPolicy)
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("[panic] %v", rec)
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "服务器内部错误", "code": "internal"})
			}
		}()
		s.setCORS(w, r)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		s.mux.ServeHTTP(w, r)
	})
}

func (s *Server) setCORS(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin == "" || len(s.cfg.CORSOrigins) == 0 {
		return
	}
	w.Header().Add("Vary", "Origin")
	for _, allowed := range s.cfg.CORSOrigins {
		// 禁止通配：`*` 即使误配置也不生效（API 带 Bearer 令牌，来源必须显式白名单）
		if allowed == "" || allowed == "*" {
			continue
		}
		if strings.EqualFold(allowed, origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Max-Age", "600")
			return
		}
	}
}

func (s *Server) routes() {
	s.mux.HandleFunc("GET /api/v1/health", s.handleHealth)
	s.mux.HandleFunc("GET /api", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "接口不存在", "code": "not_found"})
	})
	s.mux.HandleFunc("POST /api/v1/auth/register", s.limit(s.handleRegister))
	s.mux.HandleFunc("POST /api/v1/auth/login", s.limit(s.handleLogin))
	s.mux.HandleFunc("POST /api/v1/auth/logout", s.handleLogout)
	s.mux.HandleFunc("GET /api/v1/auth/me", s.handleMe)
	s.mux.HandleFunc("GET /api/v1/progress", s.authed(s.handleGetProgress))
	s.mux.HandleFunc("PUT /api/v1/progress", s.authed(s.limitedPut(s.handlePutProgress)))
	s.mux.HandleFunc("DELETE /api/v1/account", s.authed(s.limitedDelete(s.handleDeleteAccount)))
}

// handleHealth 探活：除进程存活外还 Ping 数据库——磁盘满/数据文件丢失时
// 应返回 503 让 Docker HEALTHCHECK / 负载均衡摘除，而不是继续接流量。
func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if err := s.st.Ping(); err != nil {
		log.Printf("[health] 数据库不可用: %v", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "degraded", "error": "数据库不可用", "code": "db_unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleStatic 托管前端 SPA（须在 Handler 首次使用前调用）。
// 存在的文件直接返回；否则回退 index.html（前端路由）。
// 路径在 join 前做 Clean + 前缀校验，杜绝 `..` 穿越到静态目录之外。
func (s *Server) HandleStatic(dir string) {
	if dir == "" {
		return
	}
	root, err := filepath.Abs(dir)
	if err != nil {
		root = filepath.Clean(dir)
	}
	fs := http.FileServer(http.Dir(root))
	index := filepath.Join(root, "index.html")
	s.mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		// 未知 API 路由不落入 SPA 回退（JSON 404）：匹配 /api/ 以及不带尾斜杠的 /api
		if strings.HasPrefix(r.URL.Path, "/api/") || r.URL.Path == "/api" {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "接口不存在", "code": "not_found"})
			return
		}
		cleaned := filepath.Clean("/" + r.URL.Path) // 去前导 /、折叠 .. 与 .
		p := filepath.Join(root, cleaned)
		// 防穿越：join 结果必须仍在 root 内（`..` 被 Clean 折叠后不会越界，此处双保险）
		inRoot := strings.HasPrefix(p, root+string(filepath.Separator)) || p == root
		found := false
		if inRoot {
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				found = true
			}
		}
		// 资源路径（/assets/ 或带扩展名）缺失时返回 404，不回退 index.html：
		// 否则 /assets/missing.js 会得到 200 text/html（MIME 报错且 CDN 误缓存）。
		isAsset := r.URL.Path == "/assets" || strings.HasPrefix(r.URL.Path, "/assets/") || path.Ext(r.URL.Path) != ""
		if !found {
			if isAsset {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFile(w, r, index)
			return
		}
		// Vite 产物带内容哈希可长缓存；index 不缓存；其余静态文件短缓存。
		switch {
		case strings.HasPrefix(r.URL.Path, "/assets/"):
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		case strings.EqualFold(filepath.Ext(p), ".html"):
			w.Header().Set("Cache-Control", "no-cache")
		default:
			w.Header().Set("Cache-Control", "public, max-age=3600")
		}
		fs.ServeHTTP(w, r)
	})
}

// ---- 中间件 ----

// retryAfterSec：限流窗口 60s，429 统一带 Retry-After 让客户端可退避重试。
const retryAfterSec = "60"

func writeRateLimited(w http.ResponseWriter, msg string) {
	w.Header().Set("Retry-After", retryAfterSec)
	writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": msg, "code": "rate_limited"})
}

func (s *Server) limit(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.rl.allow(s.clientIP(r)) {
			writeRateLimited(w, "请求过于频繁，请稍后再试")
			return
		}
		next(w, r)
	}
}

// limitedPut：存档写入限速器（按用户令牌前缀，120 次/分钟；正常游玩每秒至多 1 次自动保存也远够）。
func (s *Server) limitedPut(next func(http.ResponseWriter, *http.Request, *store.User)) func(http.ResponseWriter, *http.Request, *store.User) {
	return func(w http.ResponseWriter, r *http.Request, u *store.User) {
		// 按用户 ID 限速（authed 已验证令牌有效，u.ID 可信）
		if !s.prl.allow(fmt.Sprintf("u:%d", u.ID)) {
			writeRateLimited(w, "保存过于频繁，请稍后再试")
			return
		}
		next(w, r, u)
	}
}

// limitedDelete：注销账号的密码再认证限速（按用户 5 次/分钟）。
// 令牌泄露后不能借注销接口无限次猜测密码。
func (s *Server) limitedDelete(next func(http.ResponseWriter, *http.Request, *store.User)) func(http.ResponseWriter, *http.Request, *store.User) {
	return func(w http.ResponseWriter, r *http.Request, u *store.User) {
		if !s.drl.allow(fmt.Sprintf("u:%d", u.ID)) {
			writeRateLimited(w, "尝试过于频繁，请稍后再试")
			return
		}
		next(w, r, u)
	}
}

// authed 从 Authorization: Bearer 解析令牌，注入用户。
func (s *Server) authed(next func(http.ResponseWriter, *http.Request, *store.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := bearerToken(r)
		if token == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "未登录", "code": "not_authenticated"})
			return
		}
		u, err := s.st.UserByToken(token)
		if err != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "登录状态已失效，请重新登录", "code": "token_invalid"})
			return
		}
		next(w, r, u)
	}
}

// maxTokenLen：服务端令牌为 64 位十六进制；超长头直接视为无效，避免拿超长字符串查库。
const maxTokenLen = 128

func bearerToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		t := strings.TrimSpace(h[7:])
		if len(t) > maxTokenLen {
			return ""
		}
		return t
	}
	return ""
}

// clientIP：限流键。仅当直连方是可信代理（TRUSTED_PROXIES）时才采信 XFF。
// XFF 采用标准「追加」语义（每跳代理把自己的对端追加在尾部）：从右向左跳过
// 可信代理，取第一个不可信 IP；这样最左侧客户端可伪造的内容不会影响结果。
// 不可信直连一律用 RemoteAddr，防伪造 XFF 绕过限流。
func (s *Server) clientIP(r *http.Request) string {
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		peer = r.RemoteAddr
	}
	peerIP := net.ParseIP(peer)
	if peerIP == nil {
		return peer
	}
	if s.trustedProxy(peerIP) {
		var parts []string
		for _, h := range r.Header.Values("X-Forwarded-For") {
			parts = append(parts, strings.Split(h, ",")...)
		}
		for i := len(parts) - 1; i >= 0; i-- {
			ip := net.ParseIP(strings.TrimSpace(parts[i]))
			if ip == nil || s.trustedProxy(ip) {
				continue
			}
			return ip.String()
		}
	}
	return peer
}

func (s *Server) trustedProxy(peerIP net.IP) bool {
	for _, n := range s.cfg.TrustedProxies {
		if n.Contains(peerIP) {
			return true
		}
	}
	return false
}

// ---- 辅助 ----

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// maxBodyBytes：请求体上限（解码前生效，防超大 JSON 打满内存）。
// 1MB + JSON 结构开销余量；progress 的 data 字段另有精确上限（maxProgressBytes）。
const maxBodyBytes = 1<<20 + 4096

func decodeBody(r *http.Request, v any) error {
	defer r.Body.Close()
	r.Body = http.MaxBytesReader(nil, r.Body, maxBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return err
	}
	// 拒绝尾随内容（如 `{...}{...}`），避免只校验/使用第一段 JSON
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("请求体包含多余内容")
	}
	return nil
}

// writeDecodeError：请求体解码失败统一响应（超限 → 413，其余 → 400）。
func writeDecodeError(w http.ResponseWriter, err error) {
	var maxErr *http.MaxBytesError
	if errors.As(err, &maxErr) {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "请求体过大", "code": "too_large"})
		return
	}
	writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请求格式错误", "code": "bad_request"})
}

// rateLimiter：持久化滑动日志窗口（SQLite rate_hits，重启不丢、无窗口边界 2× 突发）。
// bucket 区分限流器（auth/progress/delete），key 为 IP 或用户 ID。
type rateLimiter struct {
	st     *store.Store
	bucket string
	max    int
	win    time.Duration
	stopCh chan struct{}
	once   sync.Once
}

func newRateLimiter(st *store.Store, bucket string, max int, win time.Duration) *rateLimiter {
	rl := &rateLimiter{st: st, bucket: bucket, max: max, win: win, stopCh: make(chan struct{})}
	go rl.gc()
	return rl
}

// stop 停止后台清理协程（幂等）。
func (rl *rateLimiter) stop() {
	rl.once.Do(func() { close(rl.stopCh) })
}

func (rl *rateLimiter) allow(key string) bool {
	ok, err := rl.st.AllowRateLimit(rl.bucket, key, rl.max, rl.win)
	if err != nil {
		// 计数后端不可用：限流是滥用防护而非认证，fail-open 并记录，避免 DB 故障拖垮登录。
		log.Printf("rate limiter backend error (%s/%s): %v", rl.bucket, key, err)
		return true
	}
	return ok
}

func (rl *rateLimiter) gc() {
	t := time.NewTicker(rl.win)
	defer t.Stop()
	for {
		select {
		case <-rl.stopCh:
			return
		case <-t.C:
			// 删除早于当前窗口的记录：滑动窗口只统计 ts > now-win，更旧的命中一定失效。
			if _, err := rl.st.DeleteRateLimitsBefore(time.Now().Add(-rl.win).UnixMilli()); err != nil {
				log.Printf("rate limit gc error (%s): %v", rl.bucket, err)
			}
		}
	}
}
