// Package config 读取环境变量配置（全部有默认值，零配置可跑）。
package config

import (
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	// HTTP 监听地址（默认 :8080）
	Addr string
	// SQLite 数据文件路径（默认 server/data/roaming.db）
	DBPath string
	// 允许的跨域来源（逗号分隔；默认本地 Vite）
	CORSOrigins []string
	// 登录令牌有效期
	TokenTTL time.Duration
	// 密码最小长度
	MinPasswordLen int
	// 前端静态目录（设置后本服务直接托管 SPA；留空则只做 API）
	StaticDir string
}

func Load() Config {
	return Config{
		Addr:           env("PORT", ":8080"),
		DBPath:         env("DB_PATH", "server/data/roaming.db"),
		CORSOrigins:    corsOrigins(),
		TokenTTL:       time.Duration(envInt("TOKEN_TTL_HOURS", 720)) * time.Hour,
		MinPasswordLen: envInt("MIN_PASSWORD_LEN", 6),
		StaticDir:      os.Getenv("STATIC_DIR"),
	}
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func envInt(k string, def int) int {
	if v := os.Getenv(k); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return def
}

func splitEnv(k, def string) []string {
	v := env(k, def)
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			out = append(out, s)
		}
	}
	return out
}

// corsOrigins：未设置则用本地默认；显式设为空（如生产同源部署）则返回空切片。
func corsOrigins() []string {
	v, ok := os.LookupEnv("CORS_ORIGINS")
	if !ok {
		v = "http://localhost:5173,http://127.0.0.1:5173"
	}
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			out = append(out, s)
		}
	}
	return out
}
