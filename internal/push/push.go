// Package push sends Web Push messages (RFC 8030): the payload is encrypted for
// the browser (RFC 8291, aes128gcm) and the request is signed with the app's
// VAPID key (RFC 8292). Only the standard library is used.
//
// The browser's push service (Google's for Chrome, Apple's for Safari, Mozilla's
// for Firefox) only relays the message: it can't read the encrypted payload.
package push

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Subscription is what PushSubscription.toJSON() gives in the browser.
type Subscription struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"` // the browser's public key (uncompressed P-256 point)
		Auth   string `json:"auth"`   // 16-byte authentication secret
	} `json:"keys"`
}

// Validate checks that the subscription can be sent to.
func (s Subscription) Validate() error {
	u, err := url.Parse(s.Endpoint)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return errors.New("push endpoint must be an https URL")
	}
	if k, err := b64(s.Keys.P256dh); err != nil || len(k) != 65 {
		return errors.New("bad p256dh key")
	}
	if a, err := b64(s.Keys.Auth); err != nil || len(a) != 16 {
		return errors.New("bad auth secret")
	}
	return nil
}

// ErrGone means the subscription no longer exists (the app was uninstalled or
// notifications were turned off): stop sending to it.
var ErrGone = errors.New("push subscription is gone")

// NewKey makes a VAPID key pair.
func NewKey() (*ecdsa.PrivateKey, error) { return ecdsa.GenerateKey(elliptic.P256(), rand.Reader) }

// MarshalKey and ParseKey store a VAPID key as base64 DER.
func MarshalKey(k *ecdsa.PrivateKey) (string, error) {
	der, err := x509.MarshalECPrivateKey(k)
	return base64.StdEncoding.EncodeToString(der), err
}

func ParseKey(s string) (*ecdsa.PrivateKey, error) {
	der, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return nil, err
	}
	return x509.ParseECPrivateKey(der)
}

// PublicKey is the applicationServerKey the browser subscribes with (base64url).
func PublicKey(k *ecdsa.PrivateKey) string {
	return base64.RawURLEncoding.EncodeToString(pubBytes(k))
}

func pubBytes(k *ecdsa.PrivateKey) []byte {
	e, err := k.PublicKey.ECDH()
	if err != nil {
		return nil
	}
	return e.Bytes()
}

// Options for one message.
type Options struct {
	TTL     time.Duration // how long the push service keeps it while the phone is offline
	Urgency string        // very-low | low | normal | high ("" = normal)
	Topic   string        // a newer message with the same topic replaces an undelivered one
}

// Sender signs and posts messages.
type Sender struct {
	Key     *ecdsa.PrivateKey
	Subject string // mailto: or https: contact for the push service
	Client  *http.Client
}

// Send encrypts payload for sub and posts it to the push service.
func (s *Sender) Send(ctx context.Context, sub Subscription, payload []byte, o Options) error {
	if err := sub.Validate(); err != nil {
		return err
	}
	body, err := Encrypt(sub, payload)
	if err != nil {
		return err
	}
	u, _ := url.Parse(sub.Endpoint)
	jwt, err := vapidJWT(s.Key, u.Scheme+"://"+u.Host, s.Subject, time.Now())
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	ttl := int(o.TTL / time.Second)
	if ttl <= 0 {
		ttl = 24 * 3600
	}
	req.Header.Set("TTL", strconv.Itoa(ttl))
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Authorization", "vapid t="+jwt+", k="+PublicKey(s.Key))
	if o.Urgency != "" {
		req.Header.Set("Urgency", o.Urgency)
	}
	if o.Topic != "" {
		req.Header.Set("Topic", o.Topic)
	}
	c := s.Client
	if c == nil {
		c = &http.Client{Timeout: 20 * time.Second}
	}
	res, err := c.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	msg, _ := io.ReadAll(io.LimitReader(res.Body, 512))
	switch {
	case res.StatusCode >= 200 && res.StatusCode < 300:
		return nil
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusGone:
		return ErrGone
	default:
		return fmt.Errorf("push service: %s %s", res.Status, strings.TrimSpace(string(msg)))
	}
}

// Encrypt makes an aes128gcm body (RFC 8188) for the subscription, as RFC 8291 describes.
func Encrypt(sub Subscription, payload []byte) ([]byte, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	as, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	return encrypt(sub, payload, salt, as)
}

func encrypt(sub Subscription, payload, salt []byte, as *ecdh.PrivateKey) ([]byte, error) {
	if len(payload) > 3800 {
		return nil, errors.New("push payload too large")
	}
	uaRaw, err := b64(sub.Keys.P256dh)
	if err != nil {
		return nil, err
	}
	auth, err := b64(sub.Keys.Auth)
	if err != nil {
		return nil, err
	}
	ua, err := ecdh.P256().NewPublicKey(uaRaw)
	if err != nil {
		return nil, err
	}
	shared, err := as.ECDH(ua)
	if err != nil {
		return nil, err
	}
	asPub := as.PublicKey().Bytes()
	keyInfo := "WebPush: info\x00" + string(uaRaw) + string(asPub)
	ikm, err := hkdf.Key(sha256.New, shared, auth, keyInfo, 32)
	if err != nil {
		return nil, err
	}
	cek, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	plain := append(append([]byte{}, payload...), 0x02) // 0x02: the last (only) record
	head := make([]byte, 0, 16+4+1+len(asPub))
	head = append(head, salt...)
	head = binary.BigEndian.AppendUint32(head, 4096)
	head = append(head, byte(len(asPub)))
	head = append(head, asPub...)
	return gcm.Seal(head, nonce, plain, nil), nil
}

// vapidJWT signs the ES256 token that tells the push service who is sending.
func vapidJWT(k *ecdsa.PrivateKey, aud, sub string, now time.Time) (string, error) {
	enc := base64.RawURLEncoding
	head := enc.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`))
	claims, _ := json.Marshal(map[string]any{"aud": aud, "exp": now.Add(12 * time.Hour).Unix(), "sub": sub})
	in := head + "." + enc.EncodeToString(claims)
	h := sha256.Sum256([]byte(in))
	r, s, err := ecdsa.Sign(rand.Reader, k, h[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return in + "." + enc.EncodeToString(sig), nil
}

// b64 reads base64url with or without padding (and plain base64, to be lenient).
func b64(s string) ([]byte, error) {
	s = strings.TrimRight(strings.NewReplacer("+", "-", "/", "_").Replace(strings.TrimSpace(s)), "=")
	return base64.RawURLEncoding.DecodeString(s)
}
