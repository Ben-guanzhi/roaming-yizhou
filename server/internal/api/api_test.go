package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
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
	res, _ := do(t, ts, http.MethodDelete, "/api/v1/account", token, nil)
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
