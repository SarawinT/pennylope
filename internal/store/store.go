// Package store keeps all finance data in SQLite. Every record is
// sync-able: it carries an id, a hybrid-clock timestamp (updated_at), the
// device that wrote it, a tombstone flag and a hub-assigned change counter
// (seq). Conflicts are resolved last-write-wins on (updated_at, device).
package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

// Tables lists every synced table and its data columns (sync columns excluded).
var Tables = map[string][]string{
	// type: "saving" (everyday money) or "stock" (holds stocks); "" is read as saving.
	"accounts":   {"name", "currency", "archived", "sort", "type"},
	"categories": {"name", "type", "icon", "color", "parent_id", "account_id"},
	// transfer_id links the two legs of a transfer between accounts (both carry the same id).
	// symbol, quantity and price describe a trade in a stock account: quantity units of symbol at
	// price each (account currency, major units); a positive amount is a buy, a negative one a sell.
	// card_id marks a transaction as paid with a credit card (cards table); the money still leaves the account.
	"transactions": {"date", "amount", "account_id", "category_id", "note", "exclude_report", "created_at", "transfer_id", "symbol", "quantity", "price", "card_id"},
	"budgets":      {"category_id", "amount"},
	"settings":     {"value"}, // id = setting name, e.g. month_start_day
	// A savings goal in an account. mode "account": progress is the account's balance;
	// mode "saved": progress is the sum of its goal_entries (money set aside, not moved).
	"goals":        {"name", "icon", "color", "account_id", "mode", "target", "deadline", "archived", "sort"},
	"goal_entries": {"goal_id", "date", "amount", "note"}, // amount > 0 adds to a goal, < 0 takes out
	// A credit card used from an account. Its statement closes on close_day each month and is due on the
	// next due_day after that; credit_limit is in the account's currency (minor units). paid_until is the
	// last day of the newest statement marked paid ("YYYY-MM-DD", '' = none).
	"cards": {"name", "account_id", "color", "close_day", "due_day", "credit_limit", "paid_until", "archived", "sort"},
}

// TableOrder is the order changes are emitted in (parents before children).
var TableOrder = []string{"settings", "accounts", "cards", "categories", "budgets", "goals", "transactions", "goal_entries"}

const schema = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'THB',
  archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, type TEXT NOT NULL DEFAULT 'saving',
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'expense',
  icon TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', parent_id TEXT NOT NULL DEFAULT '', account_id TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY, date TEXT NOT NULL DEFAULT '', amount INTEGER NOT NULL DEFAULT 0,
  account_id TEXT NOT NULL DEFAULT '', category_id TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  exclude_report INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT 0,
  transfer_id TEXT NOT NULL DEFAULT '', symbol TEXT NOT NULL DEFAULT '', quantity REAL NOT NULL DEFAULT 0, price REAL NOT NULL DEFAULT 0,
  card_id TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY, category_id TEXT NOT NULL DEFAULT '', amount INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '',
  account_id TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL DEFAULT 'saved', target INTEGER NOT NULL DEFAULT 0,
  deadline TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS goal_entries (
  id TEXT PRIMARY KEY, goal_id TEXT NOT NULL DEFAULT '', date TEXT NOT NULL DEFAULT '', amount INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', account_id TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '',
  close_day INTEGER NOT NULL DEFAULT 1, due_day INTEGER NOT NULL DEFAULT 1, credit_limit INTEGER NOT NULL DEFAULT 0,
  paid_until TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS card_seq ON cards(seq);
CREATE INDEX IF NOT EXISTS set_seq ON settings(seq);
CREATE INDEX IF NOT EXISTS goal_seq ON goals(seq);
CREATE INDEX IF NOT EXISTS gent_seq ON goal_entries(seq);
CREATE INDEX IF NOT EXISTS tx_date ON transactions(date);
CREATE INDEX IF NOT EXISTS tx_seq ON transactions(seq);
CREATE INDEX IF NOT EXISTS acc_seq ON accounts(seq);
CREATE INDEX IF NOT EXISTS cat_seq ON categories(seq);
CREATE INDEX IF NOT EXISTS bud_seq ON budgets(seq);
INSERT OR IGNORE INTO meta(key, value) VALUES ('seq', '0');
`

// Store is a handle to the finance database.
type Store struct {
	db     *sql.DB
	Device string
	mu     sync.Mutex
	last   int64 // hybrid clock: last timestamp issued or seen
}

// Env reads a PENNYLOPE_<name> setting, falling back to FINMGR_<name> (the
// app's name before it became Pennylope), so old setups keep working.
func Env(name string) string {
	if v := os.Getenv("PENNYLOPE_" + name); v != "" {
		return v
	}
	return os.Getenv("FINMGR_" + name)
}

// DefaultDir returns the data directory: $PENNYLOPE_DIR, or
// $XDG_DATA_HOME/pennylope (~/.local/share/pennylope). A data directory left
// by the old name (finmgr) is moved there the first time.
func DefaultDir() string {
	if d := Env("DIR"); d != "" {
		return d
	}
	base := os.Getenv("XDG_DATA_HOME")
	if base == "" {
		home, _ := os.UserHomeDir()
		base = filepath.Join(home, ".local", "share")
	}
	dir := filepath.Join(base, "pennylope")
	moveIfMissing(filepath.Join(base, "finmgr"), dir)
	return dir
}

// DBPath returns the database file in dir, renaming one left by the old name
// (finmgr.db, with its -wal and -shm files) first.
func DBPath(dir string) string {
	p := filepath.Join(dir, "pennylope.db")
	if moveIfMissing(filepath.Join(dir, "finmgr.db"), p) {
		for _, ext := range []string{"-wal", "-shm"} {
			moveIfMissing(filepath.Join(dir, "finmgr.db"+ext), p+ext)
		}
	}
	return p
}

// moveIfMissing renames old to new when new doesn't exist yet and old does.
func moveIfMissing(old, new string) bool {
	if _, err := os.Stat(new); err == nil {
		return false
	}
	if _, err := os.Stat(old); err != nil {
		return false
	}
	return os.Rename(old, new) == nil
}

// Open opens (creating if needed) the database at path.
func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	dsn := "file:" + path + "?_pragma=journal_mode(WAL)&_pragma=busy_timeout(10000)&_pragma=foreign_keys(0)&_pragma=synchronous(NORMAL)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // serialize writes inside this process
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("schema: %w", err)
	}
	if err := migrate(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	s := &Store{db: db}
	dev, err := s.Meta("device")
	if err != nil {
		return nil, err
	}
	if dev == "" {
		dev = "hub-" + NewID()[:8]
		if err := s.SetMeta("device", dev); err != nil {
			return nil, err
		}
	}
	s.Device = dev
	// Start the hybrid clock after the newest stored version, so local writes
	// always win over what is already there even if the wall clock is behind.
	for t := range Tables {
		var m sql.NullInt64
		if err := db.QueryRow(`SELECT MAX(updated_at) FROM ` + t).Scan(&m); err == nil && m.Int64 > s.last {
			s.last = m.Int64
		}
	}
	if err := s.backfillCreatedAt(); err != nil {
		db.Close()
		return nil, fmt.Errorf("backfill created_at: %w", err)
	}
	if err := s.assignCategoryAccounts(); err != nil {
		db.Close()
		return nil, fmt.Errorf("assign categories to accounts: %w", err)
	}
	return s, nil
}

// migrate adds columns introduced after the first release.
func migrate(db *sql.DB) error {
	has := func(table, col string) (bool, error) {
		rows, err := db.Query(`SELECT name FROM pragma_table_info(?)`, table)
		if err != nil {
			return false, err
		}
		defer rows.Close()
		for rows.Next() {
			var n string
			if err := rows.Scan(&n); err != nil {
				return false, err
			}
			if n == col {
				return true, nil
			}
		}
		return false, rows.Err()
	}
	if ok, err := has("transactions", "created_at"); err != nil {
		return err
	} else if !ok {
		if _, err := db.Exec(`ALTER TABLE transactions ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0`); err != nil {
			return err
		}
	}
	for _, col := range []string{"parent_id", "account_id"} {
		ok, err := has("categories", col)
		if err != nil {
			return err
		}
		if !ok {
			if _, err := db.Exec(`ALTER TABLE categories ADD COLUMN ` + col + ` TEXT NOT NULL DEFAULT ''`); err != nil {
				return err
			}
		}
	}
	if ok, err := has("transactions", "transfer_id"); err != nil {
		return err
	} else if !ok {
		if _, err := db.Exec(`ALTER TABLE transactions ADD COLUMN transfer_id TEXT NOT NULL DEFAULT ''`); err != nil {
			return err
		}
	}
	for col, def := range map[string]string{"symbol": "TEXT NOT NULL DEFAULT ''", "quantity": "REAL NOT NULL DEFAULT 0", "price": "REAL NOT NULL DEFAULT 0", "card_id": "TEXT NOT NULL DEFAULT ''"} {
		ok, err := has("transactions", col)
		if err != nil {
			return err
		}
		if !ok {
			if _, err := db.Exec(`ALTER TABLE transactions ADD COLUMN ` + col + ` ` + def); err != nil {
				return err
			}
		}
	}
	if ok, err := has("accounts", "type"); err != nil {
		return err
	} else if !ok {
		if _, err := db.Exec(`ALTER TABLE accounts ADD COLUMN type TEXT NOT NULL DEFAULT 'saving'`); err != nil {
			return err
		}
	}
	_, err := db.Exec(`CREATE INDEX IF NOT EXISTS tx_transfer ON transactions(transfer_id) WHERE transfer_id != ''`)
	return err
}

func (s *Store) Close() error { return s.db.Close() }

// DB exposes the raw handle for read-only queries.
func (s *Store) DB() *sql.DB { return s.db }

func (s *Store) Meta(key string) (string, error) {
	var v string
	err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

func (s *Store) SetMeta(key, value string) error {
	_, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, value)
	return err
}

// NewID returns a random 128-bit id as 32 hex chars.
func NewID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// now returns a hybrid-clock timestamp: wall ms, but strictly increasing and
// never behind any timestamp seen from other devices.
func (s *Store) now() int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	t := time.Now().UnixMilli()
	if t <= s.last {
		t = s.last + 1
	}
	s.last = t
	return t
}

func (s *Store) observe(t int64) {
	s.mu.Lock()
	if t > s.last {
		s.last = t
	}
	s.mu.Unlock()
}

// Change is one record version as exchanged during sync.
type Change struct {
	Table     string         `json:"table"`
	ID        string         `json:"id"`
	UpdatedAt int64          `json:"updated_at"`
	Device    string         `json:"device"`
	Deleted   bool           `json:"deleted"`
	Seq       int64          `json:"seq,omitempty"`
	Data      map[string]any `json:"data"`
}

// newer reports whether version (u1,d1) beats (u2,d2).
func newer(u1 int64, d1 string, u2 int64, d2 string) bool {
	if u1 != u2 {
		return u1 > u2
	}
	return d1 > d2
}

// Put writes a local change (stamped with this device and a fresh timestamp).
func (s *Store) Put(table, id string, data map[string]any, deleted bool) (Change, error) {
	c := Change{Table: table, ID: id, UpdatedAt: s.now(), Device: s.Device, Deleted: deleted, Data: data}
	_, err := s.Apply([]Change{c})
	return c, err
}

// PutMany writes several local changes in one transaction.
func (s *Store) PutMany(cs []Change) error {
	for i := range cs {
		cs[i].UpdatedAt = s.now()
		cs[i].Device = s.Device
	}
	_, err := s.Apply(cs)
	return err
}

// Apply merges changes last-write-wins and returns how many were accepted.
func (s *Store) Apply(changes []Change) (int, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	accepted := 0
	for _, c := range changes {
		cols, ok := Tables[c.Table]
		if !ok {
			return 0, fmt.Errorf("unknown table %q", c.Table)
		}
		if c.ID == "" || len(c.ID) > 100 {
			return 0, fmt.Errorf("bad id")
		}
		s.observe(c.UpdatedAt)
		var curU int64
		var curD string
		err := tx.QueryRow(`SELECT updated_at, device FROM `+c.Table+` WHERE id=?`, c.ID).Scan(&curU, &curD)
		if err == nil && c.Table == "transactions" {
			// Writers that don't know created_at, transfer_id, the stock fields or the card
			// (older app versions, edits built from scratch) keep the stored values.
			keep := []string{}
			if normalize("created_at", c.Data["created_at"]) == int64(0) {
				keep = append(keep, "created_at")
			}
			for _, col := range []string{"transfer_id", "symbol", "quantity", "price", "card_id"} {
				if _, ok := c.Data[col]; !ok {
					keep = append(keep, col)
				}
			}
			if len(keep) > 0 {
				vals := make([]any, len(keep))
				ptrs := make([]any, len(keep))
				for i := range vals {
					ptrs[i] = &vals[i]
				}
				if e := tx.QueryRow(`SELECT `+strings.Join(keep, ",")+` FROM transactions WHERE id=?`, c.ID).Scan(ptrs...); e == nil {
					for i, col := range keep {
						c.Data = withKey(c.Data, col, vals[i])
					}
				}
			}
		}
		if c.Table == "accounts" {
			// Writers that don't know the account type (older app versions)
			// keep the stored one; a new account without one is a saving account.
			if t, _ := c.Data["type"].(string); t == "" {
				t = AccountSaving
				if err == nil {
					_ = tx.QueryRow(`SELECT type FROM accounts WHERE id=?`, c.ID).Scan(&t)
				}
				c.Data = withKey(c.Data, "type", t)
			}
		}
		exists := err == nil
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return 0, err
		}
		if exists && !newer(c.UpdatedAt, c.Device, curU, curD) {
			continue
		}
		var seq int64
		if err := tx.QueryRow(`UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key='seq' RETURNING CAST(value AS INTEGER)`).Scan(&seq); err != nil {
			return 0, fmt.Errorf("seq: %w", err)
		}
		names := append([]string{"id", "updated_at", "device", "deleted", "seq"}, cols...)
		vals := []any{c.ID, c.UpdatedAt, c.Device, boolInt(c.Deleted), seq}
		for _, col := range cols {
			v := normalize(col, c.Data[col])
			if col == "created_at" && v == int64(0) {
				v = c.UpdatedAt // new record without a creation time: now
			}
			vals = append(vals, v)
		}
		ph := strings.TrimSuffix(strings.Repeat("?,", len(names)), ",")
		if _, err := tx.Exec(`INSERT OR REPLACE INTO `+c.Table+` (`+strings.Join(names, ",")+`) VALUES (`+ph+`)`, vals...); err != nil {
			return 0, err
		}
		accepted++
	}
	return accepted, tx.Commit()
}

var intCols = map[string]bool{"archived": true, "sort": true, "amount": true, "exclude_report": true, "created_at": true, "target": true,
	"close_day": true, "due_day": true, "credit_limit": true}

// realCols hold decimals (stock quantities and prices).
var realCols = map[string]bool{"quantity": true, "price": true}

// withKey returns a copy of m with k set to v (the caller's map is untouched).
func withKey(m map[string]any, k string, v any) map[string]any {
	out := make(map[string]any, len(m)+1)
	for key, val := range m {
		out[key] = val
	}
	out[k] = v
	return out
}

// normalize converts JSON-decoded values into what the column expects.
func normalize(col string, v any) any {
	if realCols[col] {
		switch x := v.(type) {
		case float64:
			return x
		case json.Number:
			f, _ := x.Float64()
			return f
		case int64:
			return float64(x)
		case int:
			return float64(x)
		case string:
			f, _ := strconv.ParseFloat(strings.TrimSpace(x), 64)
			return f
		default:
			return float64(0)
		}
	}
	if intCols[col] {
		switch x := v.(type) {
		case nil:
			return int64(0)
		case bool:
			return boolInt(x)
		case float64:
			return int64(math.Round(x))
		case json.Number:
			if i, err := x.Int64(); err == nil {
				return i
			}
			f, _ := x.Float64()
			return int64(math.Round(f))
		case int:
			return int64(x)
		case int64:
			return x
		default:
			return int64(0)
		}
	}
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	default:
		return fmt.Sprint(x)
	}
}

func boolInt(b bool) int64 {
	if b {
		return 1
	}
	return 0
}

// ChangesSince returns every record version with seq > since, plus the new cursor.
func (s *Store) ChangesSince(since int64) ([]Change, int64, error) {
	var out []Change
	cursor := since
	for _, t := range TableOrder {
		cols := Tables[t]
		rows, err := s.db.Query(`SELECT id, updated_at, device, deleted, seq, `+strings.Join(cols, ",")+` FROM `+t+` WHERE seq > ? ORDER BY seq`, since)
		if err != nil {
			return nil, 0, err
		}
		for rows.Next() {
			c := Change{Table: t, Data: map[string]any{}}
			var del int64
			dst := []any{&c.ID, &c.UpdatedAt, &c.Device, &del, &c.Seq}
			vals := make([]any, len(cols))
			for i := range cols {
				dst = append(dst, &vals[i])
			}
			if err := rows.Scan(dst...); err != nil {
				rows.Close()
				return nil, 0, err
			}
			c.Deleted = del != 0
			for i, col := range cols {
				switch v := vals[i].(type) {
				case []byte:
					c.Data[col] = string(v)
				default:
					c.Data[col] = v
				}
			}
			if c.Seq > cursor {
				cursor = c.Seq
			}
			out = append(out, c)
		}
		rows.Close()
	}
	return out, cursor, nil
}
