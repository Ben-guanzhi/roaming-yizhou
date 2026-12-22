package api

import (
	"bytes"
	"encoding/json"
	"io"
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

func TestRateLimiter(t *testing.T) {
	rl := newRateLimiter(3, time.Minute)
	for i := 0; i < 3; i++ {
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
	s := New(config.Config{CORSOrigins: []string{"http://localhost:5173"}, TokenTTL: time.Hour, MinPasswordLen: 6}, st)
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

// 回归：`..` 路径穿越不得读出静态目录之外的文件（Clean 折叠 + 前缀校验）。
func TestStaticPathTraversal(t *testing.T) {
	ts, dir := newStaticServer(t)
	// 在静态目录外写一个秘密文件
	secret := filepath.Join(filepath.Dir(dir), "secret.txt")
	if err := os.WriteFile(secret, []byte("TOP-SECRET"), 0o600); err != nil {
		t.Fatalf("write secret: %v", err)
	}
	for _, p := range []string{"/../secret.txt", "/..%2Fsecret.txt", "/assets/../../secret.txt"} {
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
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	res, _ := do(t, ts, http.MethodGet, "/api/v1/progress", plain, nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("过期令牌应 401，得到 %d", res.StatusCode)
	}
}
