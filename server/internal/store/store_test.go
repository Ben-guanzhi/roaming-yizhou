package store

import (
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
	if _, err := st.UserByToken(plain); err != ErrTokenInvalid {
		t.Fatalf("删除后应失效，得到 %v", err)
	}
}

func TestProgressPutGet(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("存档君", "h")
	if _, _, err := st.GetProgress(u.ID); err != ErrProgressGone {
		t.Fatalf("空存档应返回 ErrProgressGone，得到 %v", err)
	}
	if _, err := st.PutProgress(u.ID, `{"quests":{"a":true}}`); err != nil {
		t.Fatalf("PutProgress: %v", err)
	}
	data, upd, err := st.GetProgress(u.ID)
	if err != nil || data != `{"quests":{"a":true}}` || upd.IsZero() {
		t.Fatalf("GetProgress: %v %q %v", err, data, upd)
	}
	if _, err := st.PutProgress(u.ID, `{"quests":{"a":false}}`); err != nil {
		t.Fatalf("覆写: %v", err)
	}
	data, _, _ = st.GetProgress(u.ID)
	if data != `{"quests":{"a":false}}` {
		t.Fatalf("应为新值，得到 %q", data)
	}
}

func TestDeleteUserCascades(t *testing.T) {
	st := openTestStore(t)
	u, _ := st.CreateUser("注销君", "h")
	plain, _ := st.CreateSession(u.ID, time.Hour)
	_, _ = st.PutProgress(u.ID, `{"x":1}`)
	if err := st.DeleteUser(u.ID); err != nil {
		t.Fatalf("DeleteUser: %v", err)
	}
	if _, err := st.UserByToken(plain); err != ErrTokenInvalid {
		t.Fatalf("会话应级联删除，得到 %v", err)
	}
	if _, _, err := st.GetProgress(u.ID); err != ErrProgressGone {
		t.Fatalf("进度应级联删除，得到 %v", err)
	}
}
