package push

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// browser plays the user agent: it holds the subscription's private key and auth secret.
type browser struct {
	priv *ecdh.PrivateKey
	auth []byte
}

func newBrowser(t *testing.T) (*browser, Subscription) {
	priv, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	b := &browser{priv: priv, auth: make([]byte, 16)}
	rand.Read(b.auth)
	var s Subscription
	s.Endpoint = "https://push.example/abc"
	s.Keys.P256dh = base64.RawURLEncoding.EncodeToString(priv.PublicKey().Bytes())
	s.Keys.Auth = base64.RawURLEncoding.EncodeToString(b.auth)
	return b, s
}

// decrypt follows RFC 8291 from the receiving side.
func (b *browser) decrypt(t *testing.T, body []byte) []byte {
	t.Helper()
	salt, rs, idlen := body[:16], binary.BigEndian.Uint32(body[16:20]), int(body[20])
	if rs != 4096 || idlen != 65 {
		t.Fatalf("header: rs %d idlen %d", rs, idlen)
	}
	asPub, err := ecdh.P256().NewPublicKey(body[21 : 21+idlen])
	if err != nil {
		t.Fatal(err)
	}
	shared, _ := b.priv.ECDH(asPub)
	info := "WebPush: info\x00" + string(b.priv.PublicKey().Bytes()) + string(asPub.Bytes())
	ikm, _ := hkdf.Key(sha256.New, shared, b.auth, info, 32)
	cek, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	blk, _ := aes.NewCipher(cek)
	gcm, _ := cipher.NewGCM(blk)
	plain, err := gcm.Open(nil, nonce, body[21+idlen:], nil)
	if err != nil {
		t.Fatal("decrypt:", err)
	}
	if plain[len(plain)-1] != 0x02 {
		t.Fatal("missing last-record delimiter")
	}
	return plain[:len(plain)-1]
}

func TestEncryptRoundTrip(t *testing.T) {
	b, sub := newBrowser(t)
	msg := []byte(`{"title":"Food is at 84% of its budget"}`)
	body, err := Encrypt(sub, msg)
	if err != nil {
		t.Fatal(err)
	}
	if got := b.decrypt(t, body); string(got) != string(msg) {
		t.Fatalf("got %q", got)
	}
}

func TestSendSignsAndReportsGone(t *testing.T) {
	key, _ := NewKey()
	b, sub := newBrowser(t)
	var got []byte
	status := http.StatusCreated
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Content-Encoding") != "aes128gcm" || r.Header.Get("TTL") != "60" {
			t.Errorf("headers: %v", r.Header)
		}
		auth := r.Header.Get("Authorization")
		tok, k, _ := strings.Cut(strings.TrimPrefix(auth, "vapid t="), ", k=")
		if k != PublicKey(key) {
			t.Errorf("k=%s", k)
		}
		verifyJWT(t, tok, key, "https://"+r.Host)
		got, _ = io.ReadAll(r.Body)
		w.WriteHeader(status)
	}))
	defer srv.Close()
	sub.Endpoint = srv.URL + "/sub/1"
	s := &Sender{Key: key, Subject: "mailto:test@example.com", Client: srv.Client()}
	if err := s.Send(context.Background(), sub, []byte("hi"), Options{TTL: time.Minute}); err != nil {
		t.Fatal(err)
	}
	if string(b.decrypt(t, got)) != "hi" {
		t.Fatal("payload mismatch")
	}
	status = http.StatusGone
	if err := s.Send(context.Background(), sub, []byte("hi"), Options{TTL: time.Minute}); err != ErrGone {
		t.Fatalf("want ErrGone, got %v", err)
	}
}

func verifyJWT(t *testing.T, tok string, key *ecdsa.PrivateKey, aud string) {
	t.Helper()
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		t.Fatalf("jwt %q", tok)
	}
	sig, _ := base64.RawURLEncoding.DecodeString(parts[2])
	h := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if !ecdsa.Verify(&key.PublicKey, h[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		t.Fatal("bad signature")
	}
	raw, _ := base64.RawURLEncoding.DecodeString(parts[1])
	var c struct{ Aud, Sub string }
	json.Unmarshal(raw, &c)
	if c.Aud != aud || c.Sub == "" {
		t.Fatalf("claims %s", raw)
	}
}

func TestKeyRoundTrip(t *testing.T) {
	k, _ := NewKey()
	s, err := MarshalKey(k)
	if err != nil {
		t.Fatal(err)
	}
	k2, err := ParseKey(s)
	if err != nil || PublicKey(k2) != PublicKey(k) {
		t.Fatal("key changed", err)
	}
	if len(pubBytes(k)) != 65 {
		t.Fatal("public key length")
	}
}

// TestRFC8291Vector checks the encryption against the example in RFC 8291, Appendix A.
func TestRFC8291Vector(t *testing.T) {
	d := func(s string) []byte { b, _ := base64.RawURLEncoding.DecodeString(s); return b }
	as, err := ecdh.P256().NewPrivateKey(d("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"))
	if err != nil {
		t.Fatal(err)
	}
	var sub Subscription
	sub.Keys.P256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
	sub.Keys.Auth = "BTBZMqHH6r4Tts7J_aSIgg"
	body, err := encrypt(sub, []byte("When I grow up, I want to be a watermelon"), d("DGv6ra1nlYgDCS1FRnbzlw"), as)
	if err != nil {
		t.Fatal(err)
	}
	want := "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
	if got := base64.RawURLEncoding.EncodeToString(body); got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
}
