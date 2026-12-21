package auth

import "testing"

func TestHashVerify(t *testing.T) {
	h, err := Hash("correct horse battery")
	if err != nil {
		t.Fatalf("Hash: %v", err)
	}
	if !Verify("correct horse battery", h) {
		t.Fatal("正确密码应校验通过")
	}
	if Verify("wrong password", h) {
		t.Fatal("错误密码不应通过")
	}
}

func TestHashSaltsAreRandom(t *testing.T) {
	a, _ := Hash("same-password")
	b, _ := Hash("same-password")
	if a == b {
		t.Fatal("相同密码两次哈希应不同（盐随机）")
	}
	if !Verify("same-password", a) || !Verify("same-password", b) {
		t.Fatal("两个哈希都应校验通过")
	}
}

func TestVerifyMalformed(t *testing.T) {
	for _, s := range []string{"", "scrypt$1$2$3", "scrypt$a$b$c$d$e", "plain-text"} {
		if Verify("x", s) {
			t.Fatalf("非法哈希 %q 不应通过", s)
		}
	}
}
