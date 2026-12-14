// Package quotes looks up the latest market price of stock symbols, on demand (no live feed).
// Prices come from Yahoo Finance's public chart endpoint, which needs no key; only the symbols
// are sent. Answers are kept for a minute so a page drawn twice doesn't ask twice.
package quotes

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Quote is a symbol's latest price.
type Quote struct {
	Symbol   string  `json:"symbol"`
	Price    float64 `json:"price"`    // major units of Currency
	Currency string  `json:"currency"` // e.g. USD
	Time     int64   `json:"time"`     // when the market last traded, unix ms
	Name     string  `json:"name,omitempty"`
}

// Fetcher gets quotes from BaseURL (Yahoo by default; tests point it elsewhere).
type Fetcher struct {
	BaseURL string
	Client  *http.Client
	TTL     time.Duration

	mu    sync.Mutex
	cache map[string]cached
}

type cached struct {
	q   Quote
	err string
	at  time.Time
}

// New returns a Fetcher for Yahoo Finance.
func New() *Fetcher {
	return &Fetcher{BaseURL: "https://query1.finance.yahoo.com", Client: &http.Client{Timeout: 10 * time.Second}, TTL: time.Minute}
}

// Max is the most symbols one call looks up.
const Max = 60

var validSymbol = regexp.MustCompile(`^[A-Z0-9][A-Z0-9.\-^=]{0,19}$`)

// Valid reports whether s looks like a ticker Yahoo knows (fund names with spaces or brackets don't).
func Valid(s string) bool { return validSymbol.MatchString(s) }

// Get looks up each symbol (a few at a time). fresh skips the cache. The second map says why a
// symbol has no quote (unknown, not a ticker, network error).
func (f *Fetcher) Get(ctx context.Context, symbols []string, fresh bool) (map[string]Quote, map[string]string) {
	out, missing := map[string]Quote{}, map[string]string{}
	var mu sync.Mutex
	sem := make(chan struct{}, 6)
	var wg sync.WaitGroup
	seen := map[string]bool{}
	for _, s := range symbols {
		s = strings.ToUpper(strings.TrimSpace(s))
		if s == "" || seen[s] {
			continue
		}
		seen[s] = true
		if !Valid(s) {
			missing[s] = "not a market ticker"
			continue
		}
		wg.Add(1)
		go func(s string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			q, err := f.one(ctx, s, fresh)
			mu.Lock()
			defer mu.Unlock()
			if err != "" {
				missing[s] = err
			} else {
				out[s] = q
			}
		}(s)
	}
	wg.Wait()
	return out, missing
}

func (f *Fetcher) one(ctx context.Context, s string, fresh bool) (Quote, string) {
	f.mu.Lock()
	c, ok := f.cache[s]
	f.mu.Unlock()
	if ok && !fresh && time.Since(c.at) < f.TTL {
		return c.q, c.err
	}
	q, err := f.fetch(ctx, s)
	msg := ""
	if err != nil {
		msg = err.Error()
	}
	if ctx.Err() == nil { // a cancelled request says nothing about the symbol
		f.mu.Lock()
		if f.cache == nil {
			f.cache = map[string]cached{}
		}
		f.cache[s] = cached{q, msg, time.Now()}
		f.mu.Unlock()
	}
	return q, msg
}

type chartResp struct {
	Chart struct {
		Result []struct {
			Meta struct {
				Symbol             string  `json:"symbol"`
				Currency           string  `json:"currency"`
				RegularMarketPrice float64 `json:"regularMarketPrice"`
				RegularMarketTime  int64   `json:"regularMarketTime"`
				ShortName          string  `json:"shortName"`
			} `json:"meta"`
		} `json:"result"`
		Error *struct {
			Code        string `json:"code"`
			Description string `json:"description"`
		} `json:"error"`
	} `json:"chart"`
}

func (f *Fetcher) fetch(ctx context.Context, s string) (Quote, error) {
	u := f.BaseURL + "/v8/finance/chart/" + url.PathEscape(s) + "?range=1d&interval=1d"
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return Quote{}, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0") // Yahoo turns away requests without one
	res, err := f.Client.Do(req)
	if err != nil {
		return Quote{}, fmt.Errorf("couldn't reach the price service")
	}
	defer res.Body.Close()
	var body chartResp
	decErr := json.NewDecoder(res.Body).Decode(&body)
	if body.Chart.Error != nil {
		if body.Chart.Error.Code == "Not Found" {
			return Quote{}, fmt.Errorf("unknown symbol")
		}
		return Quote{}, fmt.Errorf("%s", body.Chart.Error.Description)
	}
	if res.StatusCode != 200 {
		return Quote{}, fmt.Errorf("price service answered %d", res.StatusCode)
	}
	if decErr != nil || len(body.Chart.Result) == 0 || body.Chart.Result[0].Meta.RegularMarketPrice <= 0 {
		return Quote{}, fmt.Errorf("no price")
	}
	m := body.Chart.Result[0].Meta
	return Quote{Symbol: s, Price: m.RegularMarketPrice, Currency: strings.ToUpper(m.Currency), Time: m.RegularMarketTime * 1000, Name: m.ShortName}, nil
}
