package api

import (
	"errors"
	"net/http"
	"time"

	"roamingyizhou/server/internal/store"
)

const maxProgressBytes = 1 << 20 // 1MB，防滥用

type progressResponse struct {
	Data      string `json:"data"`
	UpdatedAt string `json:"updatedAt"`
	// Version：冲突检测基线。客户端保存时原样回传上次同步到的版本；
	// -1 表示「本地还没有云端版本」（首次推送，允许创建）。
	Version int64 `json:"version"`
}

func (s *Server) handleGetProgress(w http.ResponseWriter, r *http.Request, u *store.User) {
	data, updated, version, err := s.st.GetProgress(u.ID)
	if errors.Is(err, store.ErrProgressGone) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "还没有云存档"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "读取失败"})
		return
	}
	writeJSON(w, http.StatusOK, progressResponse{
		Data: data, UpdatedAt: updated.UTC().Format(time.RFC3339), Version: int64(version),
	})
}

type putProgressRequest struct {
	Data string `json:"data"`
	// 客户端上次同步到的服务器版本号；缺省（null）= 无云端基线（首次推送，允许创建）。
	// 用整数版本而非时间戳：RFC3339 秒级字符串同秒写入必碰撞，无法做基线比较。
	BaseVersion *int64 `json:"baseVersion"`
}

func (s *Server) handlePutProgress(w http.ResponseWriter, r *http.Request, u *store.User) {
	var req putProgressRequest
	if err := decodeBody(r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "请求格式错误"})
		return
	}
	if len(req.Data) > maxProgressBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "存档过大"})
		return
	}
	// 原子条件写：基线不匹配 → 409 + 服务端当前版本（单事务，无 TOCTOU 窗口）
	base := store.ProgressVersion(-1)
	if req.BaseVersion != nil {
		base = store.ProgressVersion(*req.BaseVersion)
	}
	now, newVersion, err := s.st.PutProgress(u.ID, req.Data, base)
	if errors.Is(err, store.ErrConflict) {
		data, upd, version, gerr := s.st.GetProgress(u.ID)
		resp := progressResponse{Version: -1}
		if gerr == nil {
			resp = progressResponse{Data: data, UpdatedAt: upd.UTC().Format(time.RFC3339), Version: int64(version)}
		}
		writeJSON(w, http.StatusConflict, map[string]any{"error": "云端已有更新的存档", "serverData": resp})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "保存失败"})
		return
	}
	writeJSON(w, http.StatusOK, progressResponse{
		Data: req.Data, UpdatedAt: now.UTC().Format(time.RFC3339), Version: int64(newVersion),
	})
}

func (s *Server) handleDeleteAccount(w http.ResponseWriter, r *http.Request, u *store.User) {
	if err := s.st.DeleteUser(u.ID); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "注销失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
