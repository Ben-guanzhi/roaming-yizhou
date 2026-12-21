// Package store：SQLite 持久化（用户 / 会话 / 进度）。
// 使用纯 Go 驱动 modernc.org/sqlite，无需 cgo，单文件可备份。
package store

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

var (
	ErrUserExists   = errors.New("用户名已存在")
	ErrUserNotFound = errors.New("用户不存在")
	ErrBadPassword  = errors.New("用户名或密码错误")
	ErrTokenInvalid = errors.New("登录状态已失效")
	ErrProgressGone = errors.New("进度不存在")
)

type User struct {
	ID           int64
	Username     string
	PasswordHash string
	CreatedAt    time.Time
}

type Store struct {
	db *sql.DB
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // SQLite 单写者，避免写锁竞争
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) migrate() error {
	_, err := s.db.Exec(`
CREATE TABLE IF NOT EXISTS users (
	id            INTEGER PRIMARY KEY AUTOINCREMENT,
	username      TEXT NOT NULL UNIQUE,
	password_hash TEXT NOT NULL,
	created_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
	token_hash TEXT PRIMARY KEY,
	user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	expires_at TEXT NOT NULL,
	created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS progress (
	user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	data       TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
`)
	return err
}

// ---- 用户 ----

func (s *Store) CreateUser(username, passwordHash string) (*User, error) {
	now := time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.Exec(`INSERT INTO users(username, password_hash, created_at) VALUES(?,?,?)`, username, passwordHash, now)
	if err != nil {
		if isUniqueErr(err) {
			return nil, ErrUserExists
		}
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &User{ID: id, Username: username, PasswordHash: passwordHash, CreatedAt: time.Now().UTC()}, nil
}

func (s *Store) UserByName(username string) (*User, error) {
	row := s.db.QueryRow(`SELECT id, username, password_hash, created_at FROM users WHERE username = ?`, username)
	return scanUser(row)
}

func (s *Store) UserByID(id int64) (*User, error) {
	row := s.db.QueryRow(`SELECT id, username, password_hash, created_at FROM users WHERE id = ?`, id)
	return scanUser(row)
}

func scanUser(row *sql.Row) (*User, error) {
	var u User
	var created string
	if err := row.Scan(&u.ID, &u.Username, &u.PasswordHash, &created); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, err
	}
	u.CreatedAt, _ = time.Parse(time.RFC3339, created)
	return &u, nil
}

// DeleteUser 注销账号（会话与进度经外键级联删除）。
func (s *Store) DeleteUser(id int64) error {
	_, err := s.db.Exec(`DELETE FROM users WHERE id = ?`, id)
	return err
}

// ---- 会话 ----

// CreateSession 生成随机令牌，返回明文（仅此一次）与哈希。
func (s *Store) CreateSession(userID int64, ttl time.Duration) (plain string, err error) {
	buf := make([]byte, 32)
	if _, err = rand.Read(buf); err != nil {
		return "", err
	}
	plain = hex.EncodeToString(buf)
	hash := hashToken(plain)
	exp := time.Now().UTC().Add(ttl).Format(time.RFC3339)
	_, err = s.db.Exec(`INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?,?,?,?)`,
		hash, userID, exp, time.Now().UTC().Format(time.RFC3339))
	return plain, err
}

func (s *Store) UserByToken(plain string) (*User, error) {
	row := s.db.QueryRow(`
SELECT u.id, u.username, u.password_hash, u.created_at
FROM sessions s JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ?`, hashToken(plain))
	u, err := scanUser(row)
	if errors.Is(err, ErrUserNotFound) {
		return nil, ErrTokenInvalid
	}
	return u, err
}

func (s *Store) DeleteSession(plain string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE token_hash = ?`, hashToken(plain))
	return err
}

// DeleteUserSessions 改密/注销时使全部会话失效。
func (s *Store) DeleteUserSessions(userID int64) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE user_id = ?`, userID)
	return err
}

func hashToken(plain string) string {
	sum := sha256.Sum256([]byte(plain))
	return hex.EncodeToString(sum[:])
}

// ---- 进度 ----

func (s *Store) GetProgress(userID int64) (data string, updatedAt time.Time, err error) {
	var ts string
	err = s.db.QueryRow(`SELECT data, updated_at FROM progress WHERE user_id = ?`, userID).Scan(&data, &ts)
	if errors.Is(err, sql.ErrNoRows) {
		return "", time.Time{}, ErrProgressGone
	}
	updatedAt, _ = time.Parse(time.RFC3339, ts)
	return data, updatedAt, err
}

// PutProgress 覆盖式保存（last-write-wins，由调用方比较时间戳）。
func (s *Store) PutProgress(userID int64, data string) (time.Time, error) {
	now := time.Now().UTC()
	_, err := s.db.Exec(`
INSERT INTO progress(user_id, data, updated_at) VALUES(?,?,?)
ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
		userID, data, now.Format(time.RFC3339))
	return now, err
}

func isUniqueErr(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed")
}
