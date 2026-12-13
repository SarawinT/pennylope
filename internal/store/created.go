package store

import (
	"strconv"
	"strings"
)

// backfillCreatedAt gives transactions written before created_at existed a
// creation time, so a day's entries can be listed newest first. Rows from a
// Money Lover import were written in export order (newest first), so their
// order is reversed; anything else uses its last write time, the best guess
// left. The rows are re-stamped so other devices pick the value up on sync.
func (s *Store) backfillCreatedAt() error {
	rows, err := s.db.Query(`SELECT id, updated_at FROM transactions WHERE created_at=0 AND deleted=0 ORDER BY updated_at, id`)
	if err != nil {
		return err
	}
	type row struct {
		id string
		u  int64
	}
	var imported, other []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.u); err != nil {
			rows.Close()
			return err
		}
		if strings.HasPrefix(r.id, "ml-") {
			imported = append(imported, r)
		} else {
			other = append(other, r)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(imported)+len(other) == 0 {
		return err
	}
	created := map[string]int64{}
	for i, r := range imported {
		created[r.id] = imported[0].u + int64(len(imported)-1-i)
	}
	for _, r := range other {
		created[r.id] = r.u
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var seqStr string
	if err := tx.QueryRow(`SELECT value FROM meta WHERE key='seq'`).Scan(&seqStr); err != nil {
		return err
	}
	seq, _ := strconv.ParseInt(seqStr, 10, 64)
	st, err := tx.Prepare(`UPDATE transactions SET created_at=?, updated_at=?, device=?, seq=? WHERE id=?`)
	if err != nil {
		return err
	}
	defer st.Close()
	for _, r := range append(imported, other...) {
		seq++
		if _, err := st.Exec(created[r.id], s.now(), s.Device, seq, r.id); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`UPDATE meta SET value=? WHERE key='seq'`, strconv.FormatInt(seq, 10)); err != nil {
		return err
	}
	return tx.Commit()
}
