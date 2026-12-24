package api

import (
	"errors"
	"net/http"
	"time"

	"roamingyizhou/server/internal/auth"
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
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "还没有云存档", "code": "no_progress"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "读取失败", "code": "internal"})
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
		writeDecodeError(w, err)
		return
	}
	if len(req.Data) > maxProgressBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "存档过大", "code": "too_large"})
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
		writeJSON(w, http.StatusConflict, map[string]any{"error": "云端已有更新的存档", "code": "conflict", "serverData": resp})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "保存失败", "code": "internal"})
		return
	}
	writeJSON(w, http.StatusOK, progressResponse{
		Data: req.Data, UpdatedAt: now.UTC().Format(time.RFC3339), Version: int64(newVersion),
	})
}

type deleteAccountRequest struct {
	Password string `json:"password"`
}

// handleDeleteAccount 注销账号（级联删除会话与进度）。
// 必须携带密码再认证：令牌被盗时不可仅凭令牌不可逆销号。
func (s *Server) handleDeleteAccount(w http.ResponseWriter, r *http.Request, u *store.User) {
	var req deleteAccountRequest
	if err := decodeBody(r, &req); err != nil {
		writeDecodeError(w, err)
		return
	}
	if req.Password == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "请输入密码确认注销", "code": "password_required"})
		return
	}
	if passwordTooLong(req.Password) {
		writePasswordTooLong(w)
		return
	}
	// 再认证：按当前用户重查密码哈希并校验（UserByID 已含 PasswordHash）
	full, err := s.st.UserByID(u.ID)
	if err != nil {
		if errors.Is(err, store.ErrUserNotFound) {
			writeJSON(w, http.StatusConflict, map[string]any{"error": "账号已不存在，注销被拒绝", "code": "account_gone"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "注销失败", "code": "internal"})
		return
	}
	if !auth.Verify(req.Password, full.PasswordHash) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "密码错误，注销被拒绝", "code": "bad_password"})
		return
	}
	if err := s.st.DeleteUser(u.ID); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "注销失败", "code": "internal"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "code": "ok"})
}
