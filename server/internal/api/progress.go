package api

import (
	"errors"
	"net/http"

	"roamingyizhou/server/internal/store"
)

const maxProgressBytes = 1 << 20 // 1MB，防滥用

type progressResponse struct {
	Data      string `json:"data"`
	UpdatedAt string `json:"updatedAt"`
}

func (s *Server) handleGetProgress(w http.ResponseWriter, r *http.Request, u *store.User) {
	data, updated, err := s.st.GetProgress(u.ID)
	if errors.Is(err, store.ErrProgressGone) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "还没有云存档"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "读取失败"})
		return
	}
	writeJSON(w, http.StatusOK, progressResponse{Data: data, UpdatedAt: updated.UTC().Format("2006-01-02T15:04:05Z")})
}

type putProgressRequest struct {
	Data string `json:"data"`
	// 客户端上次同步到的服务器时间（可选）；用于检测并发覆盖
	BaseUpdatedAt string `json:"baseUpdatedAt,omitempty"`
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
	// 冲突检测：服务端比客户端基线更新 → 拒绝覆盖，返回服务端版本
	if req.BaseUpdatedAt != "" {
		_, serverUpdated, err := s.st.GetProgress(u.ID)
		if err == nil && serverUpdated.UTC().Format("2006-01-02T15:04:05Z") != req.BaseUpdatedAt {
			data, upd, _ := s.st.GetProgress(u.ID)
			writeJSON(w, http.StatusConflict, map[string]any{
				"error":      "云端已有更新的存档",
				"serverData": progressResponse{Data: data, UpdatedAt: upd.UTC().Format("2006-01-02T15:04:05Z")},
			})
			return
		}
	}
	now, err := s.st.PutProgress(u.ID, req.Data)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "保存失败"})
		return
	}
	writeJSON(w, http.StatusOK, progressResponse{Data: req.Data, UpdatedAt: now.UTC().Format("2006-01-02T15:04:05Z")})
}

func (s *Server) handleDeleteAccount(w http.ResponseWriter, r *http.Request, u *store.User) {
	if err := s.st.DeleteUser(u.ID); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "注销失败"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
