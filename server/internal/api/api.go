// Package api：HTTP 路由与处理器（标准库 net/http，Go 1.22+ 方法路由）。
package api

import (
	"encoding/json"
	"log"
	"net"
	"net/http"
	"os"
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
}

func New(cfg config.Config, st *store.Store) *Server {
	s := &Server{cfg: cfg, st: st, mux: http.NewServeMux(), rl: newRateLimiter(10, time.Minute)}
	s.routes()
	return s
}

// Handler 包装路由：恢复 panic + CORS。
func (s *Server) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("[panic] %v", rec)
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "服务器内部错误"})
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
	for _, allowed := range s.cfg.CORSOrigins {
		if allowed == "*" || strings.EqualFold(allowed, origin) {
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
	s.mux.HandleFunc("POST /api/v1/auth/register", s.limit(s.handleRegister))
	s.mux.HandleFunc("POST /api/v1/auth/login", s.limit(s.handleLogin))
	s.mux.HandleFunc("POST /api/v1/auth/logout", s.handleLogout)
	s.mux.HandleFunc("GET /api/v1/auth/me", s.handleMe)
	s.mux.HandleFunc("GET /api/v1/progress", s.authed(s.handleGetProgress))
	s.mux.HandleFunc("PUT /api/v1/progress", s.authed(s.handlePutProgress))
	s.mux.HandleFunc("DELETE /api/v1/account", s.authed(s.handleDeleteAccount))
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleStatic 托管前端 SPA（须在 Handler 首次使用前调用）。
// 存在的文件直接返回；否则回退 index.html（前端路由）。
func (s *Server) HandleStatic(dir string) {
	if dir == "" {
		return
	}
	fs := http.FileServer(http.Dir(dir))
	index := filepath.Join(dir, "index.html")
	s.mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		p := filepath.Join(dir, filepath.Clean("/"+r.URL.Path))
		if st, err := os.Stat(p); err != nil || st.IsDir() {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFile(w, r, index)
			return
		}
		fs.ServeHTTP(w, r)
	})
}

// ---- 中间件 ----

func (s *Server) limit(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.rl.allow(clientIP(r)) {
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "请求过于频繁，请稍后再试"})
			return
		}
		next(w, r)
	}
}

// authed 从 Authorization: Bearer 解析令牌，注入用户。
func (s *Server) authed(next func(http.ResponseWriter, *http.Request, *store.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := bearerToken(r)
		if token == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "未登录"})
			return
		}
		u, err := s.st.UserByToken(token)
		if err != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "登录状态已失效，请重新登录"})
			return
		}
		next(w, r, u)
	}
}

func bearerToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// ---- 辅助 ----

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// maxBodyBytes：请求体上限（解码前生效，防超大 JSON 打满内存）。
// 1MB + JSON 结构开销余量；progress 的 data 字段另有精确上限（maxProgressBytes）。
const maxBodyBytes = 1 << 20 + 4096

func decodeBody(r *http.Request, v any) error {
	defer r.Body.Close()
	r.Body = http.MaxBytesReader(nil, r.Body, maxBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	return dec.Decode(v)
}

// rateLimiter：每 IP 固定窗口计数（进程内，重启清零；足以挡暴力注册/登录）。
type rateLimiter struct {
	mu   sync.Mutex
	max  int
	win  time.Duration
	hits map[string][]time.Time
}

func newRateLimiter(max int, win time.Duration) *rateLimiter {
	rl := &rateLimiter{max: max, win: win, hits: map[string][]time.Time{}}
	go rl.gc()
	return rl
}

func (rl *rateLimiter) allow(ip string) bool {
	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()
	list := rl.hits[ip]
	kept := list[:0]
	for _, t := range list {
		if now.Sub(t) < rl.win {
			kept = append(kept, t)
		}
	}
	if len(kept) >= rl.max {
		rl.hits[ip] = kept
		return false
	}
	rl.hits[ip] = append(kept, now)
	return true
}

func (rl *rateLimiter) gc() {
	t := time.NewTicker(rl.win)
	for range t.C {
		now := time.Now()
		rl.mu.Lock()
		for ip, list := range rl.hits {
			if len(list) == 0 || now.Sub(list[len(list)-1]) > rl.win {
				delete(rl.hits, ip)
			}
		}
		rl.mu.Unlock()
	}
}
