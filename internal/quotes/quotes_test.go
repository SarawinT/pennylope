package quotes

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func fake(t *testing.T) (*Fetcher, *atomic.Int32) {
	t.Helper()
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		sym := strings.TrimPrefix(r.URL.Path, "/v8/finance/chart/")
		switch sym {
		case "NOPE":
			w.WriteHeader(404)
			fmt.Fprint(w, `{"chart":{"result":null,"error":{"code":"Not Found","description":"No data found"}}}`)
		case "DOWN":
			w.WriteHeader(500)
		default:
			fmt.Fprintf(w, `{"chart":{"result":[{"meta":{"symbol":%q,"currency":"USD","regularMarketPrice":123.45,"regularMarketTime":1797022800,"shortName":"Thing"}}],"error":null}}`, sym)
		}
	}))
	t.Cleanup(srv.Close)
	return &Fetcher{BaseURL: srv.URL, Client: srv.Client(), TTL: time.Minute}, &hits
}

func TestGet(t *testing.T) {
	f, hits := fake(t)
	got, missing := f.Get(context.Background(), []string{"amd", "AMD", "NOPE", "DOWN", "SCBSEMI(A)", ""}, false)
	if q := got["AMD"]; q.Price != 123.45 || q.Currency != "USD" || q.Time != 1797022800000 || q.Name != "Thing" {
		t.Fatalf("AMD = %+v", q)
	}
	if len(got) != 1 {
		t.Fatalf("got %v", got)
	}
	if missing["NOPE"] != "unknown symbol" || missing["SCBSEMI(A)"] != "not a market ticker" || missing["DOWN"] == "" {
		t.Fatalf("missing %v", missing)
	}
	if n := hits.Load(); n != 3 { // AMD once (deduplicated), NOPE, DOWN; the fund name is never sent
		t.Fatalf("%d requests", n)
	}
	// cached for TTL, unless fresh
	f.Get(context.Background(), []string{"AMD"}, false)
	if n := hits.Load(); n != 3 {
		t.Fatalf("cache missed: %d requests", n)
	}
	f.Get(context.Background(), []string{"AMD"}, true)
	if n := hits.Load(); n != 4 {
		t.Fatalf("fresh didn't refetch: %d requests", n)
	}
}
