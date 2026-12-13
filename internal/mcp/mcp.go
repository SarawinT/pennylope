// Package mcp implements a Model Context Protocol server (JSON-RPC 2.0) that
// exposes the finance tools. It runs over stdio (pennylope mcp) or over
// streamable HTTP (POST /mcp, single JSON responses).
package mcp

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"

	"pennylope/internal/store"
	"pennylope/internal/tools"
)

const instructions = `Personal finance data (Money Lover history and new entries).
Amounts are in major units of each account's currency (mostly THB, one USD account).
Expenses are negative in search results; get_summary reports expense as a positive number.
Use list_categories / list_accounts to learn exact names before adding or filtering.
Each account has its own categories; pass account when a category name exists in several accounts.
"This month" means the user's budgeting month, which may not start on the 1st: call get_settings for its dates.
Prefer get_summary for totals instead of summing search results yourself.
Confirm with the user before deleting or bulk-updating transactions.`

type request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type Server struct {
	Store   *store.Store
	Version string
	// OnWrite is called after a tool that may change data succeeds.
	OnWrite func()
}

var supported = map[string]bool{"2024-11-05": true, "2025-03-26": true, "2025-06-18": true, "2025-11-25": true}

// Handle processes one JSON-RPC message; it returns nil for notifications.
func (s *Server) Handle(msg []byte) *response {
	var req request
	if err := json.Unmarshal(msg, &req); err != nil {
		return &response{JSONRPC: "2.0", ID: json.RawMessage("null"), Error: &rpcError{-32700, "parse error"}}
	}
	if len(req.ID) == 0 { // notification
		return nil
	}
	res := &response{JSONRPC: "2.0", ID: req.ID}
	switch req.Method {
	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &p)
		v := p.ProtocolVersion
		if !supported[v] {
			v = "2025-06-18"
		}
		res.Result = map[string]any{
			"protocolVersion": v,
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}},
			"serverInfo":      map[string]any{"name": "pennylope", "title": "Pennylope", "version": s.Version},
			"instructions":    instructions,
		}
	case "ping":
		res.Result = map[string]any{}
	case "tools/list":
		var list []map[string]any
		for _, t := range tools.All() {
			list = append(list, map[string]any{
				"name": t.Name, "description": t.Description, "inputSchema": t.InputSchema,
				"annotations": map[string]any{"readOnlyHint": t.ReadOnly, "destructiveHint": t.Name == "delete_transaction" || t.Name == "update_category"},
			})
		}
		res.Result = map[string]any{"tools": list}
	case "tools/call":
		var p struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &p); err != nil {
			res.Error = &rpcError{-32602, "invalid params"}
			break
		}
		out, err := tools.Call(s.Store, p.Name, p.Arguments)
		if err != nil {
			res.Result = map[string]any{"isError": true, "content": []any{map[string]any{"type": "text", "text": err.Error()}}}
			break
		}
		if s.OnWrite != nil {
			for _, t := range tools.All() {
				if t.Name == p.Name && !t.ReadOnly {
					s.OnWrite()
				}
			}
		}
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		enc.SetEscapeHTML(false) // keep "Food & Beverage" readable
		enc.SetIndent("", " ")
		enc.Encode(out)
		res.Result = map[string]any{"content": []any{map[string]any{"type": "text", "text": strings.TrimSpace(buf.String())}}}
	default:
		res.Error = &rpcError{-32601, fmt.Sprintf("method %q not found", req.Method)}
	}
	return res
}

// ServeStdio reads newline-delimited JSON-RPC messages from r and writes replies to w.
func (s *Server) ServeStdio(r io.Reader, w io.Writer) error {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 4*1024*1024), 4*1024*1024)
	var mu sync.Mutex
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	for sc.Scan() {
		line := sc.Bytes()
		if len(line) == 0 {
			continue
		}
		if line[0] == '[' { // batch (older protocol versions)
			var batch []json.RawMessage
			if json.Unmarshal(line, &batch) == nil {
				var out []*response
				for _, m := range batch {
					if r := s.Handle(m); r != nil {
						out = append(out, r)
					}
				}
				if len(out) > 0 {
					mu.Lock()
					enc.Encode(out)
					mu.Unlock()
				}
				continue
			}
		}
		if resp := s.Handle(line); resp != nil {
			mu.Lock()
			err := enc.Encode(resp)
			mu.Unlock()
			if err != nil {
				return err
			}
		}
	}
	return sc.Err()
}

// ServeHTTP implements the streamable HTTP transport without server push.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		http.Error(w, "use POST", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	resp := s.Handle(body)
	if resp == nil {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}
