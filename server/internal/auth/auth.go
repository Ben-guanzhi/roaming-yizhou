// Package auth：密码哈希（scrypt）与校验。
// 存储格式：scrypt$N$r$p$base64(salt)$base64(hash)，参数随哈希保存，便于将来调参。
package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"golang.org/x/crypto/scrypt"
)

const (
	defaultN = 32768
	defaultR = 8
	defaultP = 1
	keyLen   = 32
	saltLen  = 16
)

var ErrMalformed = errors.New("密码哈希格式错误")

// Hash 生成盐并计算 scrypt 哈希，返回可存储字符串。
func Hash(password string) (string, error) {
	salt := make([]byte, saltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	dk, err := scrypt.Key([]byte(password), salt, defaultN, defaultR, defaultP, keyLen)
	if err != nil {
		return "", err
	}
	return encode(defaultN, defaultR, defaultP, salt, dk), nil
}

// Verify 校验密码；恒定时间比较哈希部分。
func Verify(password, encoded string) bool {
	n, r, p, salt, want, err := decode(encoded)
	if err != nil {
		return false
	}
	dk, err := scrypt.Key([]byte(password), salt, n, r, p, len(want))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(dk, want) == 1
}

func encode(n, r, p int, salt, dk []byte) string {
	return fmt.Sprintf("scrypt$%d$%d$%d$%s$%s",
		n, r, p,
		base64.StdEncoding.EncodeToString(salt),
		base64.StdEncoding.EncodeToString(dk))
}

func decode(s string) (n, r, p int, salt, dk []byte, err error) {
	parts := strings.Split(s, "$")
	if len(parts) != 6 || parts[0] != "scrypt" {
		return 0, 0, 0, nil, nil, ErrMalformed
	}
	n, err = strconv.Atoi(parts[1])
	if err != nil {
		return 0, 0, 0, nil, nil, ErrMalformed
	}
	r, err = strconv.Atoi(parts[2])
	if err != nil {
		return 0, 0, 0, nil, nil, ErrMalformed
	}
	p, err = strconv.Atoi(parts[3])
	if err != nil {
		return 0, 0, 0, nil, nil, ErrMalformed
	}
	salt, err = base64.StdEncoding.DecodeString(parts[4])
	if err != nil {
		return 0, 0, 0, nil, nil, ErrMalformed
	}
	dk, err = base64.StdEncoding.DecodeString(parts[5])
	if err != nil {
		return 0, 0, 0, nil, nil, ErrMalformed
	}
	return n, r, p, salt, dk, nil
}
