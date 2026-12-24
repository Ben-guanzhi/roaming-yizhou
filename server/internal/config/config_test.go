package config

import (
	"reflect"
	"testing"
)

// 回归：CORS_ORIGINS 中的通配 `*` 必须被忽略（API 带 Bearer，须显式列域名）。
func TestCorsOriginsRejectsWildcard(t *testing.T) {
	t.Setenv("CORS_ORIGINS", "*, https://example.com, *")
	got := corsOrigins()
	want := []string{"https://example.com"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("corsOrigins() = %v, want %v", got, want)
	}
}

// 回归：默认 DB_PATH 相对启动目录（在 server/ 下启动即 server/data/roaming.db，不再写出 server/server/data）。
func TestDefaultDBPathRelativeToWorkingDir(t *testing.T) {
	t.Setenv("DB_PATH", "")
	cfg := Load()
	if cfg.DBPath != "data/roaming.db" {
		t.Fatalf("默认 DBPath = %q, want data/roaming.db", cfg.DBPath)
	}
}
