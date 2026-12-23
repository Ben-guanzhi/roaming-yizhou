package api

import (
	"errors"
	"net/http"
	"testing"

	"roamingyizhou/server/internal/store"
)

// TestE2EAccountLifecycle 注册→登录→存档冲突→注销→级联清空会话与进度。
// 回归编号：P0-5（PutProgress 单事务条件写，冲突 409 + serverData）、
// R1（Go 端到端全流程覆盖）。
func TestE2EAccountLifecycle(t *testing.T) {
	s, ts := newTestServer(t)

	// 1. 注册
	token := register(t, ts, "e2e用户", "secret123")
	if token == "" {
		t.Fatal("注册应返回 token")
	}

	// 2. 登录（同名可重复登录，返回新 token）
	res, out := do(t, ts, http.MethodPost, "/api/v1/auth/login", "", map[string]string{"username": "e2e用户", "password": "secret123"})
	if res.StatusCode != http.StatusOK {
		t.Fatalf("login: %d %v", res.StatusCode, out)
	}
	loginToken, _ := out["token"].(string)
	if loginToken == "" {
		t.Fatal("登录应返回 token")
	}

	// 3. 未登录访问进度 → 401
	res, _ = do(t, ts, http.MethodGet, "/api/v1/progress", "", nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("未登录 get progress 应 401，得到 %d", res.StatusCode)
	}

	// 4. 已登录无存档 → 404
	res, _ = do(t, ts, http.MethodGet, "/api/v1/progress", loginToken, nil)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("无存档 get progress 应 404，得到 %d", res.StatusCode)
	}

	// 5. 首次 PUT（baseVersion 缺省，视为 -1）→ 200，版本 0
	res, out = do(t, ts, http.MethodPut, "/api/v1/progress", loginToken, map[string]any{"data": `{"quests":[{"id":"wander-day","step":1}]}`})
	if res.StatusCode != http.StatusOK {
		t.Fatalf("首次 put progress: %d %v", res.StatusCode, out)
	}
	if v, _ := out["version"].(float64); v != 0 {
		t.Fatalf("首次保存版本应为 0，得到 %v", out["version"])
	}

	// 6. 带过期基线的 PUT → 409，且 serverData 非空
	res, out = do(t, ts, http.MethodPut, "/api/v1/progress", loginToken, map[string]any{"data": `{"quests":[]}`, "baseVersion": 99})
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("过期基线 put 应 409，得到 %d", res.StatusCode)
	}
	if sd, ok := out["serverData"].(map[string]any); !ok || sd == nil {
		t.Fatalf("409 应带 serverData，得到 %v", out["serverData"])
	}

	// 7. 已有存档，缺省基线（-1）→ 409，不得静默覆盖
	res, _ = do(t, ts, http.MethodPut, "/api/v1/progress", loginToken, map[string]any{"data": `{"quests":[]}`})
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("已有存档 + 缺省基线应 409，得到 %d", res.StatusCode)
	}

	// 8. 一致基线 PUT → 200，版本 +1
	res, out = do(t, ts, http.MethodPut, "/api/v1/progress", loginToken, map[string]any{"data": `{"quests":[{"id":"wander-day","step":2}]}`, "baseVersion": 0})
	if res.StatusCode != http.StatusOK {
		t.Fatalf("一致基线 put 应 200，得到 %d", res.StatusCode)
	}
	if v, _ := out["version"].(float64); v != 1 {
		t.Fatalf("覆盖后版本应为 1，得到 %v", out["version"])
	}

	// 注销前保存用户 ID，用于验证级联删除
	user, err := s.st.UserByName("e2e用户")
	if err != nil {
		t.Fatalf("UserByName: %v", err)
	}
	userID := user.ID

	// 9. 注销（正确密码）→ 200
	res, _ = do(t, ts, http.MethodDelete, "/api/v1/account", loginToken, map[string]string{"password": "secret123"})
	if res.StatusCode != http.StatusOK {
		t.Fatalf("delete account: %d", res.StatusCode)
	}

	// 10. 注销后旧 token 访问 /me → 401（会话已级联删除）
	res, _ = do(t, ts, http.MethodGet, "/api/v1/auth/me", loginToken, nil)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("注销后 me 应 401，得到 %d", res.StatusCode)
	}

	// 11. 进度已级联删除（store 层查询 → ErrProgressGone）
	_, _, _, err = s.st.GetProgress(userID)
	if !errors.Is(err, store.ErrProgressGone) {
		t.Fatalf("注销后进度应 ErrProgressGone，得到 %v", err)
	}

	// 12. 会话已级联删除（旧 token 无效 → ErrTokenInvalid）
	_, err = s.st.UserByToken(loginToken)
	if !errors.Is(err, store.ErrTokenInvalid) {
		t.Fatalf("注销后令牌应 ErrTokenInvalid，得到 %v", err)
	}
}
