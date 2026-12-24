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
	ErrConflict     = errors.New("云端已有更新的存档")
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
	// 启动时清理已过期会话，避免过期行长期累积（查询层已用 expires_at > now 过滤，此处仅做磁盘回收）
	if _, err := s.db.Exec(`DELETE FROM sessions WHERE expires_at <= ?`, time.Now().UTC().Format(time.RFC3339)); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

// recreateRateHitsIfLegacy：rate_hits 旧 schema 以 (bucket,key,ts) 为主键，同毫秒
// 的多次限流调用会被 INSERT OR IGNORE 压成一行（计数偏低，限流形同虚设）。
// 检测到缺 id 列即 DROP 重建为自增 id schema；新库由 migrate 的 CREATE 直接生成。
func (s *Store) recreateRateHitsIfLegacy() error {
	// 旧 schema（复合主键，无 id 列）返回 0 行。
	var idCols int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('rate_hits') WHERE name = 'id'`).Scan(&idCols); err != nil {
		return err
	}
	if idCols > 0 {
		return nil
	}
	if _, err := s.db.Exec(`DROP TABLE rate_hits`); err != nil {
		return err
	}
	_, err := s.db.Exec(`
CREATE TABLE rate_hits (
	id     INTEGER PRIMARY KEY AUTOINCREMENT,
	bucket TEXT NOT NULL,
	key    TEXT NOT NULL,
	ts     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_hits_bucket_key_ts ON rate_hits(bucket, key, ts);
CREATE INDEX IF NOT EXISTS idx_rate_hits_ts ON rate_hits(ts);
`)
	return err
}

// Ping 验证数据库可达（health 探活用；磁盘满/文件被移除时返回错误）。
func (s *Store) Ping() error { return s.db.Ping() }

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
	updated_at TEXT NOT NULL,
	version    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
-- 旧固定窗口表 rate_limits 已废弃（改滑动日志窗口），迁移时清理
DROP TABLE IF EXISTS rate_limits;
-- 滑动日志窗口：每次请求一行（id 自增保证同毫秒多次调用各自计数）。
CREATE TABLE IF NOT EXISTS rate_hits (
	id     INTEGER PRIMARY KEY AUTOINCREMENT,
	bucket TEXT NOT NULL,
	key    TEXT NOT NULL,
	ts     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_hits_bucket_key_ts ON rate_hits(bucket, key, ts);
CREATE INDEX IF NOT EXISTS idx_rate_hits_ts ON rate_hits(ts);
`)
	if err != nil {
		return err
	}
	// 迁移旧 rate_hits（复合主键 (bucket,key,ts)）：同毫秒请求被 INSERT OR IGNORE
	// 合并成一条 → 计数偏低、限流失效。无 id 列则重建（限流数据瞬态，重建可接受）。
	if err := s.recreateRateHitsIfLegacy(); err != nil {
		return err
	}
	// 旧库迁移：progress.version 列（冲突检测基线；老数据视为版本 0）
	if _, err := s.db.Exec(`ALTER TABLE progress ADD COLUMN version INTEGER NOT NULL DEFAULT 0`); err != nil &&
		!strings.Contains(err.Error(), "duplicate column") {
		return err
	}
	return nil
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
	now := time.Now().UTC()
	// 顺手清理已过期会话（惰性清理只删被再次提交的过期令牌，其余过期行会一直残留）
	_, _ = s.db.Exec(`DELETE FROM sessions WHERE expires_at <= ?`, now.Format(time.RFC3339))
	exp := now.Add(ttl).Format(time.RFC3339)
	_, err = s.db.Exec(`INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?,?,?,?)`,
		hash, userID, exp, now.Format(time.RFC3339))
	return plain, err
}

// UserByToken 校验令牌并返回用户（不含 password_hash——令牌路径无需密码哈希，
// 减少不必要流转；需要哈希的再认证走 UserByID）。
func (s *Store) UserByToken(plain string) (*User, error) {
	// expires_at 为 RFC3339（零填充，字典序 = 时间序）；过期令牌视为无效。
	// 惰性清理：校验未命中时顺手删掉已过期的本令牌行，过期行不再累积。
	now := time.Now().UTC().Format(time.RFC3339)
	row := s.db.QueryRow(`
SELECT u.id, u.username, u.created_at
FROM sessions s JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ? AND s.expires_at > ?`, hashToken(plain), now)
	var u User
	var created string
	if err := row.Scan(&u.ID, &u.Username, &created); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			// 不再在此处发起写入：无效/过期令牌均不命中，DELETE 对垃圾令牌是无效写，
			// 会被放大为针对单 SQLite 写者的 DoS。过期行由 Open() 启动清理回收。
			return nil, ErrTokenInvalid
		}
		return nil, err
	}
	u.CreatedAt, _ = time.Parse(time.RFC3339, created)
	return &u, nil
}

// DeleteSession 幂等删除令牌会话。先查后删：令牌不存在（攻击者向 logout
// 塞任意垃圾 Bearer）时不发起写事务，避免把单写者 SQLite 打成写锁热点。
func (s *Store) DeleteSession(plain string) error {
	h := hashToken(plain)
	var one int
	err := s.db.QueryRow(`SELECT 1 FROM sessions WHERE token_hash = ?`, h).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`DELETE FROM sessions WHERE token_hash = ?`, h)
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

// ---- 限流持久化 ----

// AllowRateLimit 是滑动日志窗口限流（跨进程/重启保留，边界无 2× 突发）。
// 事务内先清理旧的命中记录，再统计窗口内既有次数；若未超限则插入本次命中。
// 超限时回滚整笔事务（既不写入本次拒绝，也不提交顺带清理，避免被拒请求写放大）。
func (s *Store) AllowRateLimit(bucket, key string, limit int, window time.Duration) (bool, error) {
	if limit <= 0 || window <= 0 {
		// 配置异常：放行，避免错误配置把服务拖坏（调用方通常不会传此值）。
		return true, nil
	}
	now := time.Now().UTC().UnixMilli()
	cutoff := now - window.Milliseconds()

	tx, err := s.db.Begin()
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(`DELETE FROM rate_hits WHERE bucket = ? AND key = ? AND ts <= ?`, bucket, key, cutoff); err != nil {
		return false, err
	}
	var count int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM rate_hits WHERE bucket = ? AND key = ? AND ts > ?`,
		bucket, key, cutoff).Scan(&count); err != nil {
		return false, err
	}
	if count >= limit {
		return false, nil // 延迟 Rollback 丢弃本次计数
	}
	if _, err := tx.Exec(`INSERT INTO rate_hits(bucket, key, ts) VALUES(?,?,?)`, bucket, key, now); err != nil {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

// DeleteRateLimitsBefore 删除早于 ts（Unix 毫秒）的命中记录（GC 用）。
func (s *Store) DeleteRateLimitsBefore(ts int64) (int64, error) {
	res, err := s.db.Exec(`DELETE FROM rate_hits WHERE ts < ?`, ts)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ---- 进度 ----
// ProgressVersion：进度版本号。冲突检测用整数比较（RFC3339 秒级字符串同秒必碰撞，
// 不能做基线比较），version 单调递增，客户端原样回传上次同步到的版本。
type ProgressVersion int64

func (s *Store) GetProgress(userID int64) (data string, updatedAt time.Time, version ProgressVersion, err error) {
	var ts string
	err = s.db.QueryRow(`SELECT data, updated_at, version FROM progress WHERE user_id = ?`, userID).Scan(&data, &ts, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return "", time.Time{}, 0, ErrProgressGone
	}
	updatedAt, _ = time.Parse(time.RFC3339, ts)
	return data, updatedAt, version, err
}

// PutProgress 覆盖式保存，基线必须与云端状态一致：
//   - 无存档：基线必须为 -1（无存档 = 任何版本之前的状态），否则 ErrConflict；
//   - 已有存档：基线必须等于当前版本，否则 ErrConflict（包括 -1 / 其他负数：
//     「基线未知」的客户端不得静默覆盖其他设备已有存档）。
//
// 单事务条件写，无 TOCTOU 窗口；UPDATE ... WHERE version = base 双保险。
func (s *Store) PutProgress(userID int64, data string, baseVersion ProgressVersion) (time.Time, ProgressVersion, error) {
	now := time.Now().UTC()
	tx, err := s.db.Begin()
	if err != nil {
		return time.Time{}, 0, err
	}
	defer func() { _ = tx.Rollback() }()

	var cur ProgressVersion
	err = tx.QueryRow(`SELECT version FROM progress WHERE user_id = ?`, userID).Scan(&cur)
	if errors.Is(err, sql.ErrNoRows) {
		if baseVersion != -1 {
			return time.Time{}, 0, ErrConflict
		}
		if _, err = tx.Exec(`INSERT INTO progress(user_id, data, updated_at, version) VALUES(?,?,?,0)`,
			userID, data, now.Format(time.RFC3339)); err != nil {
			return time.Time{}, 0, err
		}
		if err = tx.Commit(); err != nil {
			return time.Time{}, 0, err
		}
		return now, 0, nil
	}
	if err != nil {
		return time.Time{}, 0, err
	}
	if baseVersion < 0 || cur != baseVersion {
		return time.Time{}, 0, ErrConflict
	}
	newVersion := cur + 1
	res, err := tx.Exec(`UPDATE progress SET data = ?, updated_at = ?, version = ? WHERE user_id = ?`,
		data, now.Format(time.RFC3339), newVersion, userID)
	if err != nil {
		return time.Time{}, 0, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return time.Time{}, 0, ErrConflict
	}
	if err = tx.Commit(); err != nil {
		return time.Time{}, 0, err
	}
	return now, newVersion, nil
}

func isUniqueErr(err error) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed")
}
