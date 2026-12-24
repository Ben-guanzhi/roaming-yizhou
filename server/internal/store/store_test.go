package store

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

func openTestStore(t *testing.T) *Store {
	t.Helper()
	st, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func TestUserCreateAndLookup(t *testing.T) {
	st := openTestStore(t)
	u, err := st.CreateUser("阿力", "hash-a")
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	if u.ID == 0 {
		t.Fatal("应分配自增 ID")
	}
	if _, err := st.CreateUser("阿力", "hash-b"); err != ErrUserExists {
		t.Fatalf("重复用户名应返回 ErrUserExists，得到 %v", err)
	}
	got, err := st.UserByName("阿力")
	if err != nil || got.ID != u.ID {
		t.Fatalf("UserByName: %v %+v", err, got)
	}
	if _, err := st.UserByName("不存在"); err != ErrUserNotFound {
		t.Fatalf("不存在用户应返回 ErrUserNotFound，得到 %v", err)
	}
}

func TestSessionLifecycle(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("小芳", "h")
	plain, err := st.CreateSession(u.ID, time.Hour)
	if err != nil || plain == "" {
		t.Fatalf("CreateSession: %v %q", err, plain)
	}
	got, err := st.UserByToken(plain)
	if err != nil || got.ID != u.ID {
		t.Fatalf("UserByToken: %v %+v", err, got)
	}
	if _, err := st.UserByToken("not-a-real-token"); err != ErrTokenInvalid {
		t.Fatalf("无效令牌应返回 ErrTokenInvalid，得到 %v", err)
	}
	if err := st.DeleteSession(plain); err != nil {
		t.Fatalf("DeleteSession: %v", err)
	}
	// 不存在的令牌：先查后删，无写事务也不报错（防向单写者打写放大）
	if err := st.DeleteSession("no-such-token"); err != nil {
		t.Fatalf("DeleteSession(不存在) 应幂等 nil，得到 %v", err)
	}
	if _, err := st.UserByToken(plain); err != ErrTokenInvalid {
		t.Fatalf("删除后应失效，得到 %v", err)
	}
}

// 回归：过期会话必须失效（TTL 曾完全无效——UserByToken 不查 expires_at）。
func TestSessionExpiry(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("过期君", "h")
	plain, err := st.CreateSession(u.ID, -time.Hour) // 已过期
	if err != nil || plain == "" {
		t.Fatalf("CreateSession: %v %q", err, plain)
	}
	if _, err := st.UserByToken(plain); err != ErrTokenInvalid {
		t.Fatalf("过期令牌应返回 ErrTokenInvalid，得到 %v", err)
	}
	// 有效令牌不受影响
	plain2, _ := st.CreateSession(u.ID, time.Hour)
	if _, err := st.UserByToken(plain2); err != nil {
		t.Fatalf("未过期令牌应有效，得到 %v", err)
	}
}

func TestProgressPutGet(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("存档君", "h")
	if _, _, _, err := st.GetProgress(u.ID); err != ErrProgressGone {
		t.Fatalf("空存档应返回 ErrProgressGone，得到 %v", err)
	}
	if _, _, err := st.PutProgress(u.ID, `{"quests":{"a":true}}`, -1); err != nil {
		t.Fatalf("PutProgress: %v", err)
	}
	data, upd, ver, err := st.GetProgress(u.ID)
	if err != nil || data != `{"quests":{"a":true}}` || upd.IsZero() || ver != 0 {
		t.Fatalf("GetProgress: %v %q %v %d", err, data, upd, ver)
	}
	if _, _, err := st.PutProgress(u.ID, `{"quests":{"a":false}}`, 0); err != nil {
		t.Fatalf("覆写: %v", err)
	}
	data, _, ver, _ = st.GetProgress(u.ID)
	if data != `{"quests":{"a":false}}` || ver != 1 {
		t.Fatalf("应为新值且版本递增，得到 %q %d", data, ver)
	}
}

// 回归：冲突检测必须是原子的版本基线比较（曾为「读-比-写」三步，并发下静默丢更新；
// 且 RFC3339 秒级时间戳同秒写入必碰撞）。
func TestProgressConflictVersion(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("冲突君", "h")
	// 首次推送（无基线）
	if _, _, err := st.PutProgress(u.ID, `{"v":1}`, -1); err != nil {
		t.Fatalf("首次推送: %v", err)
	}
	// 基线过期（模拟另一设备已推送）→ 冲突
	if _, _, err := st.PutProgress(u.ID, `{"v":2}`, 99); err != ErrConflict {
		t.Fatalf("过期基线应 ErrConflict，得到 %v", err)
	}
	// 无存档时带基线 → 冲突（防「删除后复活」类覆盖）
	u2, _ := st.CreateUser("无档君", "h")
	if _, _, err := st.PutProgress(u2.ID, `{"x":1}`, 0); err != ErrConflict {
		t.Fatalf("无存档带基线应 ErrConflict，得到 %v", err)
	}
	// 已有存档但基线未知（-1 / 其他负数）→ 冲突，不得静默覆盖其他设备的存档
	if _, _, err := st.PutProgress(u.ID, `{"v":2}`, -1); err != ErrConflict {
		t.Fatalf("已有存档 + 基线 -1 应 ErrConflict，得到 %v", err)
	}
	if _, _, err := st.PutProgress(u.ID, `{"v":2}`, -5); err != ErrConflict {
		t.Fatalf("已有存档 + 负基线应 ErrConflict，得到 %v", err)
	}
	// 正确基线 → 成功且版本 +1
	if _, _, err := st.PutProgress(u.ID, `{"v":3}`, 0); err != nil {
		t.Fatalf("正确基线: %v", err)
	}
	_, _, ver, _ := st.GetProgress(u.ID)
	if ver != 1 {
		t.Fatalf("版本应为 1，得到 %d", ver)
	}
}

// 回归：创建新会话时顺手清理已过期会话，过期令牌行不再无限累积。
func TestCreateSessionCleansExpired(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("会话清理", "h")
	expired, err := st.CreateSession(u.ID, -time.Hour)
	if err != nil || expired == "" {
		t.Fatalf("创建过期会话: %v", err)
	}
	if _, err := st.CreateSession(u.ID, time.Hour); err != nil {
		t.Fatalf("创建有效会话: %v", err)
	}
	var n int
	if err := st.db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE user_id = ?`, u.ID).Scan(&n); err != nil {
		t.Fatalf("count sessions: %v", err)
	}
	if n != 1 {
		t.Fatalf("过期会话应被清理，剩余会话数应为 1，得到 %d", n)
	}
}

// 回归：滑动窗口在边界不产生 2× 突发——相邻两个固定窗口各打满一次时，
// 第二个窗口的后续请求仍应被拒（固定窗口会在边界放行 2×limit）。
func TestRateLimiterSlidingWindow(t *testing.T) {
	st := openTestStore(t)
	win := 1200 * time.Millisecond
	limit := 3
	for i := range limit {
		ok, err := st.AllowRateLimit("sliding", "1.2.3.4", limit, win)
		if err != nil || !ok {
			t.Fatalf("前 %d 次应放行（第 %d 次）: ok=%v err=%v", limit, i+1, ok, err)
		}
	}
	// 跨过 1 秒固定窗口边界，但仍在滑动窗口内
	time.Sleep(1100 * time.Millisecond)
	ok, err := st.AllowRateLimit("sliding", "1.2.3.4", limit, win)
	if err != nil {
		t.Fatalf("AllowRateLimit: %v", err)
	}
	if ok {
		t.Fatal("仍在滑动窗口内的请求不应因固定窗口边界而放行")
	}
	// 窗口真正过期后应恢复放行
	time.Sleep(300 * time.Millisecond)
	ok, err = st.AllowRateLimit("sliding", "1.2.3.4", limit, win)
	if err != nil || !ok {
		t.Fatalf("窗口过期后应放行: ok=%v err=%v", ok, err)
	}
}

// 回归：旧库 rate_hits（复合主键 (bucket,key,ts)、无 id 列）打开时必须自动重建为
// 自增 id schema，否则 INSERT OR IGNORE 会把同毫秒命中合并、限流被绕过。
func TestOpenMigratesLegacyRateHits(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	if _, err := db.Exec(`CREATE TABLE rate_hits (
		bucket TEXT NOT NULL,
		key TEXT NOT NULL,
		ts INTEGER NOT NULL,
		PRIMARY KEY (bucket, key, ts)
	)`); err != nil {
		t.Fatalf("建旧表: %v", err)
	}
	db.Close()

	st, err := Open(path)
	if err != nil {
		t.Fatalf("Open(旧库): %v", err)
	}
	defer st.Close()
	var idCols int
	if err := st.db.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('rate_hits') WHERE name = 'id'`).Scan(&idCols); err != nil {
		t.Fatalf("查列: %v", err)
	}
	if idCols != 1 {
		t.Fatal("旧 rate_hits 应被重建为带 id 列的新 schema")
	}
	allowed := 0
	for range 5 {
		if ok, err := st.AllowRateLimit("migrated", "k", 2, time.Minute); err != nil {
			t.Fatalf("AllowRateLimit: %v", err)
		} else if ok {
			allowed++
		}
	}
	if allowed != 2 {
		t.Fatalf("迁移后应恰好放行 2 次，实际 %d 次", allowed)
	}
}

// 回归：同一毫秒内的连续调用必须各自计数。旧 schema 主键 (bucket,key,ts) +
// INSERT OR IGNORE 会把同毫秒命中合并成一行 → 计数偏低、限流被绕过。
func TestRateLimiterCountsSameMillisecond(t *testing.T) {
	st := openTestStore(t)
	limit := 2
	allowed := 0
	for range 5 {
		ok, err := st.AllowRateLimit("same-ms", "k", limit, time.Minute)
		if err != nil {
			t.Fatalf("AllowRateLimit: %v", err)
		}
		if ok {
			allowed++
		}
	}
	if allowed != limit {
		t.Fatalf("同一毫秒内应恰好放行 %d 次，实际 %d 次（同毫秒命中未分别计数）", limit, allowed)
	}
}

func TestDeleteUserCascades(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("注销君", "h")
	plain, _ := st.CreateSession(u.ID, time.Hour)
	_, _, _ = st.PutProgress(u.ID, `{"x":1}`, -1)
	if err := st.DeleteUser(u.ID); err != nil {
		t.Fatalf("DeleteUser: %v", err)
	}
	if _, err := st.UserByToken(plain); err != ErrTokenInvalid {
		t.Fatalf("会话应级联删除，得到 %v", err)
	}
	if _, _, _, err := st.GetProgress(u.ID); err != ErrProgressGone {
		t.Fatalf("进度应级联删除，得到 %v", err)
	}
}
