package api

import (
	"bytes"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"roamingyizhou/server/internal/config"
	"roamingyizhou/server/internal/store"
)

func newTestServer(t *testing.T) (*Server, *httptest.Server) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "api.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	cfg := config.Config{
		CORSOrigins:    []string{"http://localhost:5173"},
		TokenTTL:       time.Hour,
		MinPasswordLen: 6,
	}
	s := New(cfg, st)
	t.Cleanup(s.Close)
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	return s, ts
}

func do(t *testing.T, ts *httptest.Server, method, path, token string, body any) (*http.Response, map[string]any) {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode: %v", err)
		}
	}
	req, err := http.NewRequest(method, ts.URL+path, &buf)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := ts.Client().Do(req)
	if err != nil {
		t.Fatalf("do: %v", err)
	}
	defer res.Body.Close()
	var out map[string]any
	_ = json.NewDecoder(res.Body).Decode(&out)
	return res, out
}

func register(t *testing.T, ts *httptest.Server, username, password string) string {
	t.Helper()
	res, out := do(t, ts, http.MethodPost, "/api/v1/auth/register", "", map[string]string{"username": username, "password": password})
	if res.StatusCode != http.StatusOK {
		t.Fatalf("注册失败 %d: %v", res.StatusCode, out)
	}
	token, _ := out["token"].(string)
	if token == "" {
		t.Fatal("注册应返回 token")
	}
	return token
}

func TestHealth(t *testing.T) {
	_, ts := newTestServer(t)
	res, out := do(t, ts, http.MethodGet, "/api/v1/health", "", nil)
	if res.StatusCode != 200 || out["status"] != "ok" {
		t.Fatalf("health: %d %v", res.StatusCode, out)
	}
}

// 数据库不可达（数据文件被关/移除）时 health 必须 503，让编排层摘除实例。
func TestHealthDegradesWhenStoreDown(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "health.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	s := New(config.Config{CORSOrigins: []string{"http://localhost:5173"}, TokenTTL: time.Hour, MinPasswordLen: 6}, st)
	t.Cleanup(s.Close)
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	if res, _ := do(t, ts, http.MethodGet, "/api/v1/health", "", nil); res.StatusCode != 200 {
		t.Fatalf("store 开着时 health 应 200，got %d", res.StatusCode)
	}
	_ = st.Close()
	res, out := do(t, ts, http.MethodGet, "/api/v1/health", "", nil)
	if res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("store 关闭后 health 应 503，got %d %v", res.StatusCode, out)
	}
	if out["code"] != "db_unavailable" {
		t.Fatalf("health degraded 响应缺 code = %v", out)
	}
}

// 回归：向 logout 塞任意垃圾令牌仍 200 幂等（幂等设计），但不产生写事务（防写放大）。
func TestLogoutInvalidTokenIdempotent(t *testing.T) {
	_, ts := newTestServer(t)
	for range 3 {
		res, _ := do(t, ts, http.MethodPost, "/api/v1/auth/logout", "", nil)
		if res.StatusCode != 200 {
			t.Fatalf("logout 无令牌应幂等 200，得到 %d", res.StatusCode)
		}
	}
	// 与真令牌同语义：垃圾 token 也 200（store 层先查后删，无行即不写）
	res, _ := do(t, ts, http.MethodPost, "/api/v1/auth/logout", "garbage-token-not-exist", nil)
	if res.StatusCode != 200 {
		t.Fatalf("logout 垃圾令牌应 200，得到 %d", res.StatusCode)
	}
}

// 回归：429 必须带 Retry-After，客户端可退避重试。
func TestRateLimitedCarriesRetryAfter(t *testing.T) {
	s, ts := newTestServer(t)
	for s.rl.allow("127.0.0.1") {
	}
	res, out := do(t, ts, http.MethodPost, "/api/v1/auth/register", "",
		map[string]string{"username": "x", "password": "secret123"})
	if res.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("桶满应 429，得到 %d %v", res.StatusCode, out)
	}
	if got := res.Header.Get("Retry-After"); got != "60" {
		t.Fatalf("429 应带 Retry-After: 60，得到 %q", got)
	}
}

// 回归：安全头（nosniff/XFO/Referrer/CSP）在服务本体下发——直连后端不经 Caddy 也不漏。
func TestSecurityHeaders(t *testing.T) {
	_, ts := newTestServer(t)
	res, _ := do(t, ts, http.MethodGet, "/api/v1/health", "", nil)
	if got := res.Header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("API 响应应带 nosniff，得到 %q", got)
	}
	if got := res.Header.Get("X-Frame-Options"); got != "DENY" {
		t.Fatalf("API 响应应带 X-Frame-Options: DENY，得到 %q", got)
	}
	if got := res.Header.Get("Referrer-Policy"); got != "strict-origin-when-cross-origin" {
		t.Fatalf("API 响应应带 Referrer-Policy，得到 %q", got)
	}
	csp := res.Header.Get("Content-Security-Policy")
	for _, want := range []string{"default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "connect-src 'self'"} {
		if !strings.Contains(csp, want) {
			t.Fatalf("CSP 缺少 %q，得到 %q", want, csp)
		}
	}
}

func TestRegisterLoginMeLogout(t *testing.T) {
	_, ts := newTestServer(t)
	token := register(t, ts, "旅行者", "secret123")

	res, out := do(t, ts, http.MethodGet, "/api/v1/auth/me", token, nil)
	if res.StatusCode != 200 {
		t.Fatalf("me: %d %v", res.StatusCode, out)
	}
	if out["user"].(map[string]any)["username"] != "旅行者" {
		t.Fatalf("me 用户错误: %v", out)
	}

	res, _ = do(t, ts, http.MethodPost, "/api/v1/auth/logout", token, nil)
	if res.StatusCode != 200 {
		t.Fatalf("logout: %d", res.StatusCode)
	}
	res, _ = do(t, ts, http.MethodGet, "/api/v1/auth/me", token, nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("登出后 me 应 401，得到 %d", res.StatusCode)
	}

	// 重新登录（同名仍可用）
	res, out = do(t, ts, http.MethodPost, "/api/v1/auth/login", "", map[string]string{"username": "旅行者", "password": "secret123"})
	if res.StatusCode != 200 {
		t.Fatalf("login: %d %v", res.StatusCode, out)
	}
}

func TestRegisterValidation(t *testing.T) {
	_, ts := newTestServer(t)
	res, _ := do(t, ts, http.MethodPost, "/api/v1/auth/register", "", map[string]string{"username": "ab", "password": "secret123"})
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("过短用户名应 400，得到 %d", res.StatusCode)
	}
	res, _ = do(t, ts, http.MethodPost, "/api/v1/auth/register", "", map[string]string{"username": "合法名字", "password": "123"})
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("过短密码应 400，得到 %d", res.StatusCode)
	}
	register(t, ts, "唯一用户", "secret123")
	res, _ = do(t, ts, http.MethodPost, "/api/v1/auth/register", "", map[string]string{"username": "唯一用户", "password": "secret123"})
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("重复注册应 409，得到 %d", res.StatusCode)
	}
}

func TestLoginWrongPassword(t *testing.T) {
	_, ts := newTestServer(t)
	register(t, ts, "密码君", "right-pass")
	res, _ := do(t, ts, http.MethodPost, "/api/v1/auth/login", "", map[string]string{"username": "密码君", "password": "wrong-pass"})
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("错误密码应 401，得到 %d", res.StatusCode)
	}
}

func TestProgressFlow(t *testing.T) {
	_, ts := newTestServer(t)
	token := register(t, ts, "存档者", "secret123")

	// 未登录不可访问
	res, _ := do(t, ts, http.MethodGet, "/api/v1/progress", "", nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("未登录应 401，得到 %d", res.StatusCode)
	}
	// 无存档
	res, _ = do(t, ts, http.MethodGet, "/api/v1/progress", token, nil)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("无存档应 404，得到 %d", res.StatusCode)
	}
	// 保存（首次推送：baseVersion 缺省 = -1）
	res, out := do(t, ts, http.MethodPut, "/api/v1/progress", token, map[string]any{"data": `{"done":2}`})
	if res.StatusCode != 200 {
		t.Fatalf("put: %d %v", res.StatusCode, out)
	}
	if v, _ := out["version"].(float64); v != 0 {
		t.Fatalf("首次保存版本应为 0，得到 %v", out["version"])
	}
	// 读取
	res, out = do(t, ts, http.MethodGet, "/api/v1/progress", token, nil)
	if res.StatusCode != 200 || out["data"] != `{"done":2}` {
		t.Fatalf("get: %d %v", res.StatusCode, out)
	}
	if v, _ := out["version"].(float64); v != 0 {
		t.Fatalf("get 版本应为 0，得到 %v", out["version"])
	}
	// 带基线的冲突：基线与服务器版本不一致 → 409
	res, out = do(t, ts, http.MethodPut, "/api/v1/progress", token, map[string]any{"data": `{"done":3}`, "baseVersion": 99})
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("过期基线应 409，得到 %d", res.StatusCode)
	}
	if sd, _ := out["serverData"].(map[string]any); sd == nil {
		t.Fatalf("409 应带 serverData，得到 %v", out)
	}
	// 已有存档但未带基线（缺省 = -1）→ 409，不得静默覆盖
	res, _ = do(t, ts, http.MethodPut, "/api/v1/progress", token, map[string]any{"data": `{"done":9}`})
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("已有存档 + 缺省基线应 409，得到 %d", res.StatusCode)
	}
	res, _ = do(t, ts, http.MethodPut, "/api/v1/progress", token, map[string]any{"data": `{"done":9}`, "baseVersion": -1})
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("已有存档 + baseVersion=-1 应 409，得到 %d", res.StatusCode)
	}
	// 基线一致 → 覆盖成功且版本 +1
	res, out = do(t, ts, http.MethodPut, "/api/v1/progress", token, map[string]any{"data": `{"done":4}`, "baseVersion": 0})
	if res.StatusCode != 200 {
		t.Fatalf("一致基线应 200，得到 %d", res.StatusCode)
	}
	if v, _ := out["version"].(float64); v != 1 {
		t.Fatalf("覆盖后版本应为 1，得到 %v", out["version"])
	}
	// 无存档用户带基线推送 → 409（防复活覆盖）
	token2 := register(t, ts, "无档者", "secret123")
	res, _ = do(t, ts, http.MethodPut, "/api/v1/progress", token2, map[string]any{"data": `{"x":1}`, "baseVersion": 0})
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("无存档带基线应 409，得到 %d", res.StatusCode)
	}
}

func TestDeleteAccount(t *testing.T) {
	_, ts := newTestServer(t)
	token := register(t, ts, "注销者", "secret123")
	// 无密码 → 400（再认证强制）
	res, _ := do(t, ts, http.MethodDelete, "/api/v1/account", token, nil)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("无密码注销应 400，得到 %d", res.StatusCode)
	}
	// 错密码 → 401
	res, _ = do(t, ts, http.MethodDelete, "/api/v1/account", token, map[string]string{"password": "wrong"})
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("错密码注销应 401，得到 %d", res.StatusCode)
	}
	// 正确密码 → 200，令牌随之失效
	res, _ = do(t, ts, http.MethodDelete, "/api/v1/account", token, map[string]string{"password": "secret123"})
	if res.StatusCode != 200 {
		t.Fatalf("delete: %d", res.StatusCode)
	}
	res, _ = do(t, ts, http.MethodGet, "/api/v1/auth/me", token, nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("注销后应 401，得到 %d", res.StatusCode)
	}
}

// 回归：注销密码再认证按用户限流（5 次/分钟），第 6 次直接 429。
func TestDeleteAccountRateLimited(t *testing.T) {
	_, ts := newTestServer(t)
	token := register(t, ts, "限流注销", "secret123")
	for i := range 5 {
		res, _ := do(t, ts, http.MethodDelete, "/api/v1/account", token, nil)
		if res.StatusCode != http.StatusBadRequest {
			t.Fatalf("第 %d 次应进入处理器返回 400，得到 %d", i+1, res.StatusCode)
		}
	}
	res, _ := do(t, ts, http.MethodDelete, "/api/v1/account", token, map[string]string{"password": "secret123"})
	if res.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("第 6 次应被限流 429，得到 %d", res.StatusCode)
	}
}

// 回归：尾随 JSON 必须拒绝；超大请求体返回 413 而非 400。
func TestDecodeBodyRejectsTrailingAndOversize(t *testing.T) {
	_, ts := newTestServer(t)
	req, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/auth/login",
		strings.NewReader(`{"username":"abc","password":"secret123"}{"x":1}`))
	req.Header.Set("Content-Type", "application/json")
	res, err := ts.Client().Do(req)
	if err != nil {
		t.Fatalf("trailing request: %v", err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("尾随 JSON 应 400，得到 %d", res.StatusCode)
	}

	big := strings.Repeat("x", (1<<20)+8192)
	req2, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/auth/login",
		strings.NewReader(`{"username":"`+big+`","password":"secret123"}`))
	req2.Header.Set("Content-Type", "application/json")
	res2, err := ts.Client().Do(req2)
	if err != nil {
		t.Fatalf("oversize request: %v", err)
	}
	res2.Body.Close()
	if res2.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("超大请求体应 413，得到 %d", res2.StatusCode)
	}
}

// 回归：XFF 从右向左取首个不可信 IP（左侧可被客户端伪造）；不可信直连不采信 XFF。
func TestClientIPSelection(t *testing.T) {
	_, trusted, err := net.ParseCIDR("127.0.0.1/32")
	if err != nil {
		t.Fatalf("ParseCIDR: %v", err)
	}
	s := &Server{cfg: config.Config{TrustedProxies: []*net.IPNet{trusted}}}
	cases := []struct {
		name   string
		remote string
		xff    []string
		want   string
	}{
		{"左侧伪造被忽略", "127.0.0.1:1234", []string{"1.1.1.1, 203.0.113.9"}, "203.0.113.9"},
		{"跳过尾部可信代理", "127.0.0.1:1234", []string{"203.0.113.9, 127.0.0.1"}, "203.0.113.9"},
		{"多行 XFF", "127.0.0.1:1234", []string{"1.1.1.1", "203.0.113.9"}, "203.0.113.9"},
		{"全为可信/非法 → 回退直连", "127.0.0.1:1234", []string{"127.0.0.1, not-an-ip"}, "127.0.0.1"},
		{"不可信直连不采信 XFF", "198.51.100.10:5555", []string{"203.0.113.9"}, "198.51.100.10"},
	}
	for _, c := range cases {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.RemoteAddr = c.remote
		for _, h := range c.xff {
			req.Header.Add("X-Forwarded-For", h)
		}
		if got := s.clientIP(req); got != c.want {
			t.Errorf("%s: 期望 %s，得到 %s", c.name, c.want, got)
		}
	}
}

func newRateLimitTestStore(t *testing.T) *store.Store {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "rl.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func TestRateLimiter(t *testing.T) {
	st := newRateLimitTestStore(t)
	rl := newRateLimiter(st, "test", 3, time.Minute)
	defer rl.stop()
	for i := range 3 {
		if !rl.allow("1.2.3.4") {
			t.Fatalf("前 3 次应放行（第 %d 次被拒）", i+1)
		}
	}
	if rl.allow("1.2.3.4") {
		t.Fatal("第 4 次应被限流")
	}
	if !rl.allow("5.6.7.8") {
		t.Fatal("不同 IP 不受影响")
	}
}

// 回归：重启（新的 limiter 实例，共享同一 store）后计数保留，不能因重启清零。
func TestRateLimiterPersistsAcrossRestart(t *testing.T) {
	st := newRateLimitTestStore(t)
	rl := newRateLimiter(st, "persist", 3, time.Minute)
	defer rl.stop()
	for i := range 3 {
		if !rl.allow("1.2.3.4") {
			t.Fatalf("前 3 次应放行（第 %d 次）", i+1)
		}
	}
	rl2 := newRateLimiter(st, "persist", 3, time.Minute)
	defer rl2.stop()
	if rl2.allow("1.2.3.4") {
		t.Fatal("重启后计数应保留：第 4 次应被限流")
	}
	if !rl2.allow("5.6.7.8") {
		t.Fatal("不同 key 不受影响")
	}
	// bucket 隔离：其它限流器不共享计数
	rl3 := newRateLimiter(st, "other", 3, time.Minute)
	defer rl3.stop()
	if !rl3.allow("1.2.3.4") {
		t.Fatal("不同 bucket 不应共享计数")
	}
}

// 固定窗口在窗口边界后重置（用短窗口避免 sleep 1 分钟）。
func TestRateLimiterWindowResets(t *testing.T) {
	st := newRateLimitTestStore(t)
	rl := newRateLimiter(st, "short", 3, 2*time.Second)
	defer rl.stop()
	for i := range 3 {
		if !rl.allow("1.2.3.4") {
			t.Fatalf("前 3 次应放行（第 %d 次）", i+1)
		}
	}
	if rl.allow("1.2.3.4") {
		t.Fatal("窗口内第 4 次应被限流")
	}
	time.Sleep(2100 * time.Millisecond)
	if !rl.allow("1.2.3.4") {
		t.Fatal("窗口过后应重置并放行")
	}
}

// 回归：进程重启后 auth 限流计数保留（10 次/分钟/IP），第 11 次仍 429。
// 直接令桶满（避免 scrypt 注册耗时导致窗口穿越），再走接口验证。
func TestRateLimitPersistsAcrossRestartAPI(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "restart.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	cfg := config.Config{CORSOrigins: []string{"http://localhost:5173"}, TokenTTL: time.Hour, MinPasswordLen: 6}

	s1 := New(cfg, st)
	ts1 := httptest.NewServer(s1.Handler())
	for i := range 10 {
		if !s1.rl.allow("127.0.0.1") {
			t.Fatalf("前 %d 次应放行", i+1)
		}
	}
	res, _ := do(t, ts1, http.MethodPost, "/api/v1/auth/register", "",
		map[string]string{"username": "userap", "password": "secret123"})
	if res.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("桶满后注册应 429，得到 %d", res.StatusCode)
	}
	s1.Close()
	ts1.Close()

	// "重启"：新 Server 共享同一 SQLite，计数不应清零。
	s2 := New(cfg, st)
	ts2 := httptest.NewServer(s2.Handler())
	t.Cleanup(func() { s2.Close(); ts2.Close() })
	res, _ = do(t, ts2, http.MethodPost, "/api/v1/auth/register", "",
		map[string]string{"username": "userbp", "password": "secret123"})
	if res.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("重启后桶应仍满：%d", res.StatusCode)
	}
}

// 回归：处理器 panic 由 Handler 恢复中间件兜底 500 JSON（进程不崩、不泄露堆栈）。
func TestPanicRecovery(t *testing.T) {
	s, ts := newTestServer(t)
	s.mux.HandleFunc("GET /api/v1/_panic", func(http.ResponseWriter, *http.Request) {
		panic("boom")
	})
	res, out := do(t, ts, http.MethodGet, "/api/v1/_panic", "", nil)
	if res.StatusCode != http.StatusInternalServerError {
		t.Fatalf("panic 应返回 500，得到 %d", res.StatusCode)
	}
	if out["error"] != "服务器内部错误" {
		t.Fatalf("panic 响应体 = %v", out)
	}
	if out["code"] != "internal" {
		t.Fatalf("panic 响应缺 machine-readable code = %v", out)
	}
}

// ---- 静态托管 / CORS / 路径穿越 / 过期令牌 ----

// newStaticServer 组装带静态目录的服务（验证 HandleStatic 路径）。
func newStaticServer(t *testing.T) (*httptest.Server, string) {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "static.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>SPA</html>"), 0o644); err != nil {
		t.Fatalf("write index: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "app.js"), []byte("console.log(1)"), 0o644); err != nil {
		t.Fatalf("write app.js: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "assets"), 0o755); err != nil {
		t.Fatalf("mkdir assets: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "assets", "app-abc123.js"), []byte("console.log(2)"), 0o644); err != nil {
		t.Fatalf("write hashed asset: %v", err)
	}
	s := New(config.Config{CORSOrigins: []string{"http://localhost:5173"}, TokenTTL: time.Hour, MinPasswordLen: 6}, st)
	t.Cleanup(s.Close)
	s.HandleStatic(dir)
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	return ts, dir
}

// 回归：静态托管存在的文件直接返回，未知路径回退 index.html（SPA 前端路由）。
func TestStaticServingAndFallback(t *testing.T) {
	ts, _ := newStaticServer(t)
	res, err := ts.Client().Get(ts.URL + "/app.js")
	if err != nil {
		t.Fatalf("get app.js: %v", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("app.js 应 200，得到 %d", res.StatusCode)
	}
	body, _ := io.ReadAll(res.Body)
	if !strings.Contains(string(body), "console.log(1)") {
		t.Fatalf("app.js 内容错误: %q", body)
	}
	// 未知路径回退 index.html
	res2, err := ts.Client().Get(ts.URL + "/some/spa/route")
	if err != nil {
		t.Fatalf("get spa route: %v", err)
	}
	defer res2.Body.Close()
	body2, _ := io.ReadAll(res2.Body)
	if !strings.Contains(string(body2), "SPA") {
		t.Fatalf("SPA 回退应返回 index.html，得到 %q", body2)
	}
}

// 回归：缺失资源 404 不回退 index；哈希资源 immutable；index/SPA 深链 no-cache。
func TestStaticNotFoundAndCacheHeaders(t *testing.T) {
	ts, _ := newStaticServer(t)
	get := func(p string) (*http.Response, string) {
		req, _ := http.NewRequest(http.MethodGet, ts.URL+p, nil)
		res, err := ts.Client().Do(req)
		if err != nil {
			t.Fatalf("get %s: %v", p, err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		return res, string(body)
	}
	for _, p := range []string{"/assets/missing.js", "/missing.png", "/assets/nope"} {
		res, body := get(p)
		if res.StatusCode != http.StatusNotFound {
			t.Fatalf("%s 应 404，得到 %d (%q)", p, res.StatusCode, body)
		}
		if strings.Contains(body, "SPA") {
			t.Fatalf("%s 不应回退 index: %q", p, body)
		}
	}
	res, body := get("/api/v1/unknown")
	if res.StatusCode != http.StatusNotFound || strings.Contains(body, "SPA") || !strings.Contains(body, "not_found") {
		t.Fatalf("未知 API 应 JSON 404，得到 %d %q", res.StatusCode, body)
	}
	res, body = get("/some/spa/route")
	if res.StatusCode != http.StatusOK || !strings.Contains(body, "SPA") {
		t.Fatalf("SPA 深链应回退 index，得到 %d %q", res.StatusCode, body)
	}
	if got := res.Header.Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("index 应 no-cache，得到 %q", got)
	}
	res, _ = get("/assets/app-abc123.js")
	if res.StatusCode != http.StatusOK || !strings.Contains(res.Header.Get("Cache-Control"), "immutable") {
		t.Fatalf("哈希资源应 200 immutable，得到 %d %q", res.StatusCode, res.Header.Get("Cache-Control"))
	}
	res, _ = get("/app.js")
	if res.StatusCode != http.StatusOK || res.Header.Get("Cache-Control") != "public, max-age=3600" {
		t.Fatalf("普通静态应短缓存，得到 %d %q", res.StatusCode, res.Header.Get("Cache-Control"))
	}
}

// 回归：API 路径（含无尾斜杠 /api 与深层嵌套未知路由）不落入 SPA 回退，统一 JSON 404。
func TestStaticAPIRoutesReturnJSON404(t *testing.T) {
	ts, _ := newStaticServer(t)
	for _, p := range []string{"/api", "/api/", "/api/v1/unknown", "/api/v1/deep/nested/route"} {
		req, _ := http.NewRequest(http.MethodGet, ts.URL+p, nil)
		res, err := ts.Client().Do(req)
		if err != nil {
			t.Fatalf("get %s: %v", p, err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != http.StatusNotFound {
			t.Fatalf("%s 应 404，得到 %d (%q)", p, res.StatusCode, body)
		}
		if strings.Contains(string(body), "SPA") || !strings.Contains(string(body), "not_found") {
			t.Fatalf("%s 应返回 JSON not_found，不回退 SPA，得到 %q", p, body)
		}
	}
}

// 回归：误配 CORS_ORIGINS=* 不得放行任意来源（带 Bearer 的 API 必须显式白名单）。
func TestCORSRejectsWildcard(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "cors.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	s := New(config.Config{CORSOrigins: []string{"*"}, TokenTTL: time.Hour, MinPasswordLen: 6}, st)
	t.Cleanup(s.Close)
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	req, _ := http.NewRequest(http.MethodOptions, ts.URL+"/api/v1/health", nil)
	req.Header.Set("Origin", "https://evil.example")
	res, err := ts.Client().Do(req)
	if err != nil {
		t.Fatalf("preflight: %v", err)
	}
	defer res.Body.Close()
	if got := res.Header.Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("通配配置不应回显 Origin，得到 %q", got)
	}
}

// 回归：超长密码/令牌在进入 scrypt / 查库前被拒（防 CPU 与 DB 滥用）。
func TestPasswordAndTokenLengthLimits(t *testing.T) {
	_, ts := newTestServer(t)
	long := strings.Repeat("a", maxPasswordRunes+1)
	res, out := do(t, ts, http.MethodPost, "/api/v1/auth/register", "", map[string]string{"username": "长密码用户", "password": long})
	if res.StatusCode != http.StatusBadRequest || out["code"] != "password_too_long" {
		t.Fatalf("超长注册密码应 400 password_too_long，得到 %d %v", res.StatusCode, out)
	}
	res, out = do(t, ts, http.MethodPost, "/api/v1/auth/login", "", map[string]string{"username": "长密码用户", "password": long})
	if res.StatusCode != http.StatusBadRequest || out["code"] != "password_too_long" {
		t.Fatalf("超长登录密码应 400 password_too_long，得到 %d %v", res.StatusCode, out)
	}
	token := register(t, ts, "边界密码", strings.Repeat("b", maxPasswordRunes))
	res, out = do(t, ts, http.MethodDelete, "/api/v1/account", token, map[string]string{"password": long})
	if res.StatusCode != http.StatusBadRequest || out["code"] != "password_too_long" {
		t.Fatalf("超长注销密码应 400 password_too_long，得到 %d %v", res.StatusCode, out)
	}
	longToken := strings.Repeat("f", maxTokenLen+1)
	res, out = do(t, ts, http.MethodGet, "/api/v1/auth/me", longToken, nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("超长令牌应 401，得到 %d %v", res.StatusCode, out)
	}
}

// 回归：`..` 路径穿越不得读出静态目录之外的文件（Clean 折叠 + 前缀校验）。
func TestStaticPathTraversal(t *testing.T) {
	ts, dir := newStaticServer(t)
	// 在静态目录外写一个秘密文件
	secret := filepath.Join(filepath.Dir(dir), "secret.txt")
	if err := os.WriteFile(secret, []byte("TOP-SECRET"), 0o600); err != nil {
		t.Fatalf("write secret: %v", err)
	}
	for _, p := range []string{
		"/../secret.txt", "/..%2Fsecret.txt", "/assets/../../secret.txt",
		"/api/../secret.txt", "/api/v1/../../secret.txt", "/api/v1/..%2F..%2Fsecret.txt",
	} {
		req, _ := http.NewRequest(http.MethodGet, ts.URL+p, nil)
		res, err := ts.Client().Do(req)
		if err != nil {
			t.Fatalf("get %s: %v", p, err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if strings.Contains(string(body), "TOP-SECRET") {
			t.Fatalf("路径穿越泄露秘密文件: %s → %q", p, body)
		}
		if strings.HasPrefix(p, "/api") && strings.Contains(string(body), "SPA") {
			t.Fatalf("API 路径不应回退 SPA: %s → %q", p, body)
		}
	}
}

// 回归：CORS 白名单命中时回显 Origin 与允许方法；未命中时不回 CORS 头。
func TestCORSHeaders(t *testing.T) {
	ts, _ := newStaticServer(t)
	// 命中白名单
	req, _ := http.NewRequest(http.MethodOptions, ts.URL+"/api/v1/health", nil)
	req.Header.Set("Origin", "http://localhost:5173")
	res, err := ts.Client().Do(req)
	if err != nil {
		t.Fatalf("preflight: %v", err)
	}
	defer res.Body.Close()
	if got := res.Header.Get("Access-Control-Allow-Origin"); got != "http://localhost:5173" {
		t.Fatalf("CORS Origin 应回显，得到 %q", got)
	}
	if res.StatusCode != http.StatusNoContent {
		t.Fatalf("OPTIONS 预检应 204，得到 %d", res.StatusCode)
	}
	// 未命中白名单：不回 CORS 头
	req2, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/health", nil)
	req2.Header.Set("Origin", "http://evil.example")
	res2, err := ts.Client().Do(req2)
	if err != nil {
		t.Fatalf("health: %v", err)
	}
	defer res2.Body.Close()
	if got := res2.Header.Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("非白名单 Origin 不应回 CORS 头，得到 %q", got)
	}
}

// F1 回归：携带垃圾/无效 Bearer 令牌的受保护端点应返回 401，而非 500（无写入放大，不触及单 SQLite 写者）。
func TestInvalidTokenAuthMe401(t *testing.T) {
	_, ts := newTestServer(t)
	res, out := do(t, ts, http.MethodGet, "/api/v1/auth/me", "garbage-token-that-never-exists", nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("无效令牌访问 /me 应 401，得到 %d %v", res.StatusCode, out)
	}
	if out["code"] != "token_invalid" {
		t.Fatalf("无效令牌应返回 code token_invalid，得到 %v", out["code"])
	}
}

// F3 回归：不带尾斜杠的 /api 应返回 JSON 404，而非 SPA index.html（200 text/html）。
func TestApiNoSlashReturns404JSON(t *testing.T) {
	s, ts := newTestServer(t)
	_ = s
	res, out := do(t, ts, http.MethodGet, "/api", "", nil)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("GET /api 应 404 JSON，得到 %d %v", res.StatusCode, out)
	}
	if ct := res.Header.Get("Content-Type"); ct != "application/json; charset=utf-8" && ct != "application/json" {
		t.Fatalf("/api 应返回 JSON Content-Type，得到 %q", ct)
	}
	if out["code"] != "not_found" {
		t.Fatalf("/api 应返回 code not_found，得到 %v", out["code"])
	}
}

// 回归：过期令牌在 API 层返回 401（store 层 TestSessionExpiry 已覆盖，此处验证 HTTP 链路）。
func TestExpiredTokenAPI(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "expired.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	u, err := st.CreateUser("过期客", "h")
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	plain, err := st.CreateSession(u.ID, -time.Hour) // 已过期
	if err != nil || plain == "" {
		t.Fatalf("CreateSession: %v %q", err, plain)
	}
	s := New(config.Config{CORSOrigins: []string{"http://localhost:5173"}, TokenTTL: time.Hour, MinPasswordLen: 6}, st)
	t.Cleanup(s.Close)
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	res, _ := do(t, ts, http.MethodGet, "/api/v1/progress", plain, nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("过期令牌应 401，得到 %d", res.StatusCode)
	}
}

// F2 回归：并发注销时，账号已不存在应返回 409 而非 500。
func TestDeleteAccountGone409(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "delete409.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	// 创建并立即删除该用户，使 UserByID 返回 ErrUserNotFound，模拟并发注销后的状态。
	u, err := st.CreateUser("并发客", "secret123")
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	if err := st.DeleteUser(u.ID); err != nil {
		t.Fatalf("DeleteUser: %v", err)
	}
	s := New(config.Config{CORSOrigins: []string{"http://localhost:5173"}, TokenTTL: time.Hour, MinPasswordLen: 6}, st)
	t.Cleanup(s.Close)
	body := strings.NewReader(`{"password":"secret123"}`)
	req := httptest.NewRequest(http.MethodDelete, "http://localhost/api/v1/account", body)
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	s.handleDeleteAccount(w, req, u)
	if w.Code != http.StatusConflict {
		t.Fatalf("账号已不存在注销应 409，得到 %d body=%s", w.Code, w.Body.String())
	}
	var out map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &out)
	if out["code"] != "account_gone" {
		t.Fatalf("应返回 code account_gone，得到 %v", out["code"])
	}
}
