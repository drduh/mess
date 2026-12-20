// Package event defines events written by the eslogger pipeline.
package event

import (
	"math"
	"path"
	"strconv"
	"strings"
	"time"
)

// NoAUID is the audit uid of a session nobody logged in to.
const NoAUID = ^uint32(0)

type Event struct {
	Time time.Time `json:"time"`
	Seq  int64     `json:"seq,omitempty"` // global sequence number
	File string    `json:"-"`             // log file the events were read from

	PID   int `json:"pid"`
	PPID  int `json:"ppid"`
	OPPID int `json:"oppid,omitempty"` // original parent, present when it differs from ppid
	RPID  int `json:"rpid,omitempty"`  // responsible process
	SID   int `json:"sid,omitempty"`   // session id

	Sys  bool    `json:"sys"`            // caller is a platform binary
	UID  uint32  `json:"uid"`            // effective uid of the caller
	AUID *uint32 `json:"auid,omitempty"` // audit uid; nil when log predates it
	Path string  `json:"path"`           // executable that called exec
	Team string  `json:"team"`           // empty when absent or null in the log
	Sign string  `json:"sign"`

	TTY    string   `json:"tty,omitempty"`    // controlling terminal
	CWD    string   `json:"cwd,omitempty"`    // working directory of the exec
	CPU    int      `json:"cpu,omitempty"`    // mach cpu type of the image
	Script string   `json:"script,omitempty"` // shebang named an interpreter
	Cmd    []string `json:"cmd"`              // argv of the new image
	Env    []string `json:"env,omitempty"`    // environment, limited variables

	Target Target `json:"tgt,omitzero"`
}

// Target represents the image an exec started.
type Target struct {
	Path string `json:"path"`
	Sys  bool   `json:"sys"`
	Team string `json:"team,omitempty"`
	Sign string `json:"sign,omitempty"`
	UID  uint32 `json:"uid"` // effective uid the image starts with
	CS   uint32 `json:"cs"`  // raw code signing flags

	CDHash string    `json:"cdhash,omitempty"`
	Size   int64     `json:"size,omitempty"`
	MTime  time.Time `json:"mtime,omitzero"`
	Birth  time.Time `json:"birth,omitzero"`  // when the file appeared
	Owner  uint32    `json:"owner,omitempty"` // st_uid
	Mode   uint32    `json:"mode,omitempty"`  // st_mode
	Flags  uint32    `json:"flags,omitempty"` // st_flags
}

func (t Target) Known() bool { return t.Path != "" }

func (e *Event) Image() string {
	if e.Target.Known() {
		return e.Target.Path
	}
	return e.Argv0()
}

func (e *Event) Argv0() string {
	if len(e.Cmd) > 0 && e.Cmd[0] != "" {
		return e.Cmd[0]
	}
	return "(no argv)"
}

func (e *Event) ResolvedArgv0() string {
	a := e.Argv0()
	if e.CWD == "" || !strings.Contains(a, "/") || strings.HasPrefix(a, "/") {
		return ""
	}
	return path.Join(e.CWD, a)
}

// ParseUID reads a uid from a string such as "501" or "uid 501".
func ParseUID(s string) (uint32, bool) {
	s = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "uid "))
	n, err := strconv.ParseUint(s, 10, 64)
	if err != nil || n > math.MaxUint32 {
		return 0, false
	}

	return uint32(n), true
}

func (e *Event) Audit() (uint32, bool) {
	if e.AUID == nil || *e.AUID == NoAUID {
		return 0, false
	}
	return *e.AUID, true
}

// HostOf is the host named in a capture file such as mess-v1-host-20261231120000.log.
func HostOf(file string) string {
	base := file
	if i := strings.LastIndex(base, "/"); i >= 0 {
		base = base[i+1:]
	}

	if i := strings.Index(base, "."); i >= 0 {
		base = base[:i]
	}

	parts := strings.Split(base, "-")
	if len(parts) < 2 {
		return ""
	}

	parts = parts[1:]
	kept := parts[:0]

	for _, p := range parts {
		if !allDigits(p) {
			kept = append(kept, p)
		}
	}

	parts = kept
	if len(parts) > 1 && isVersion(parts[0]) {
		parts = parts[1:]
	}

	return strings.Join(parts, "-")
}

// allDigits is whether s is a number and nothing else.
func allDigits(s string) bool {
	if s == "" {
		return false
	}

	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}

	return true
}

// isVersion is whether s is a format version: v and digits.
func isVersion(s string) bool {
	if len(s) < 2 || (s[0] != 'v' && s[0] != 'V') {
		return false
	}

	for i := 1; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}

	return true
}
