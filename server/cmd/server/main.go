// 漫游宜州 · 账号与云存档服务（Go + SQLite）。
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"roamingyizhou/server/internal/api"
	"roamingyizhou/server/internal/config"
	"roamingyizhou/server/internal/store"
)

// apiHandler 组装 API 与（可选）静态托管，返回服务对象以便优雅关闭。
func apiHandler(cfg config.Config, st *store.Store) (*api.Server, http.Handler) {
	s := api.New(cfg, st)
	s.HandleStatic(cfg.StaticDir)
	return s, s.Handler()
}

func main() {
	cfg := config.Load()
	if dir := filepath.Dir(cfg.DBPath); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			log.Fatalf("创建数据目录失败: %v", err)
		}
	}
	st, err := store.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("打开数据库失败: %v", err)
	}
	defer st.Close()

	apiSrv, handler := apiHandler(cfg, st)
	defer apiSrv.Close()
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		// 请求体上限在前端中间件把控；这里补超时，避免慢连接长期占用 goroutine
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 30 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		log.Printf("漫游宜州服务已启动 %s（数据: %s）", cfg.Addr, cfg.DBPath)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("服务退出: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	log.Println("正在关闭…")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
