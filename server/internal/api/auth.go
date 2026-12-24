package api

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"roamingyizhou/server/internal/auth"
	"roamingyizhou/server/internal/store"
)

var usernameRe = regexp.MustCompile(`^[\p{Han}A-Za-z0-9_]{3,24}$`)

// maxPasswordRunes：密码长度上限（防超长口令打满 scrypt 内存/CPU；128 位足够放长密码）。
const maxPasswordRunes = 128

func passwordTooLong(p string) bool { return utf8.RuneCountInString(p) > maxPasswordRunes }

func writePasswordTooLong(w http.ResponseWriter) {
	writeJSON(w, http.StatusBadRequest, map[string]any{"error": "密码不能超过 128 位", "code": "password_too_long"})
}

type authRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type userResponse struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
}

type tokenResponse struct {
	Token string       `json:"token"`
	User  userResponse `json:"user"`
}

func validUsername(s string) bool { return usernameRe.MatchString(s) }

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req authRequest
	if err := decodeBody(r, &req); err != nil {
		writeDecodeError(w, err)
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if !validUsername(req.Username) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "用户名需为 3-24 位汉字、字母、数字或下划线", "code": "invalid_username"})
		return
	}
	if utf8.RuneCountInString(req.Password) < s.cfg.MinPasswordLen {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "密码至少 6 位", "code": "password_too_short"})
		return
	}
	if passwordTooLong(req.Password) {
		writePasswordTooLong(w)
		return
	}
	hash, err := auth.Hash(req.Password)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "注册失败，请稍后再试", "code": "internal"})
		return
	}
	u, err := s.st.CreateUser(req.Username, hash)
	if errors.Is(err, store.ErrUserExists) {
		writeJSON(w, http.StatusConflict, map[string]any{"error": "用户名已被占用", "code": "user_exists"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "注册失败，请稍后再试", "code": "internal"})
		return
	}
	s.issueSession(w, u)
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req authRequest
	if err := decodeBody(r, &req); err != nil {
		writeDecodeError(w, err)
		return
	}
	if passwordTooLong(req.Password) {
		writePasswordTooLong(w)
		return
	}
	u, err := s.st.UserByName(strings.TrimSpace(req.Username))
	if err != nil {
		// 用户不存在也走一次哈希，避免时序侧信道
		_, _ = auth.Hash(req.Password)
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "用户名或密码错误", "code": "bad_credentials"})
		return
	}
	if !auth.Verify(req.Password, u.PasswordHash) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "用户名或密码错误", "code": "bad_credentials"})
		return
	}
	s.issueSession(w, u)
}

func (s *Server) issueSession(w http.ResponseWriter, u *store.User) {
	token, err := s.st.CreateSession(u.ID, s.cfg.TokenTTL)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "登录失败，请稍后再试", "code": "internal"})
		return
	}
	writeJSON(w, http.StatusOK, tokenResponse{Token: token, User: userResponse{ID: u.ID, Username: u.Username}})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if token := bearerToken(r); token != "" {
		_ = s.st.DeleteSession(token)
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	token := bearerToken(r)
	if token == "" {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "未登录", "code": "not_authenticated"})
		return
	}
	u, err := s.st.UserByToken(token)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "登录状态已失效，请重新登录", "code": "token_invalid"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": userResponse{ID: u.ID, Username: u.Username}})
}
