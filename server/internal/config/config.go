// Package config 读取环境变量配置（全部有默认值，零配置可跑）。
package config

import (
	"net"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	// HTTP 监听地址（默认 127.0.0.1:8080，仅本机；容器/对外经 PORT 显式设置）
	Addr string
	// SQLite 数据文件路径（默认 data/roaming.db，相对启动目录；按 README 在 server/ 下启动即 server/data/roaming.db）
	DBPath string
	// 允许的跨域来源（逗号分隔；默认本地 Vite）
	CORSOrigins []string
	// 登录令牌有效期
	TokenTTL time.Duration
	// 密码最小长度
	MinPasswordLen int
	// 前端静态目录（设置后本服务直接托管 SPA；留空则只做 API）
	StaticDir string
	// 可信反向代理的 X-Forwarded-For 信任列表（CIDR/IP，逗号分隔）。
	// 只有直连方 RemoteAddr 落在此列表内，才采信其 XFF：从右向左跳过可信
	// 代理后取第一个不可信 IP（防左侧伪造）；否则用 RemoteAddr。
	TrustedProxies []*net.IPNet
}

func Load() Config {
	return Config{
		Addr:           env("PORT", "127.0.0.1:8080"),
		DBPath:         env("DB_PATH", "data/roaming.db"),
		CORSOrigins:    corsOrigins(),
		TokenTTL:       time.Duration(envInt("TOKEN_TTL_HOURS", 720)) * time.Hour,
		MinPasswordLen: envInt("MIN_PASSWORD_LEN", 6),
		StaticDir:      os.Getenv("STATIC_DIR"),
		TrustedProxies: parseProxies(env("TRUSTED_PROXIES", "")),
	}
}

// parseProxies：解析 CIDR/IP 列表为信任网段（非法条目跳过）。
func parseProxies(v string) []*net.IPNet {
	if strings.TrimSpace(v) == "" {
		return nil
	}
	var out []*net.IPNet
	for _, p := range strings.Split(v, ",") {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if _, ipNet, err := net.ParseCIDR(p); err == nil {
			out = append(out, ipNet)
			continue
		}
		if ip := net.ParseIP(p); ip != nil {
			out = append(out, &net.IPNet{IP: ip, Mask: net.CIDRMask(len(ip)*8, len(ip)*8)})
		}
	}
	return out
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
// 通配 `*` 会被丢弃（带 Authorization 的 API 不允许任意来源，须显式列域名）。
func corsOrigins() []string {
	v, ok := os.LookupEnv("CORS_ORIGINS")
	if !ok {
		v = "http://localhost:5173,http://127.0.0.1:5173"
	}
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" && s != "*" {
			out = append(out, s)
		}
	}
	return out
}
