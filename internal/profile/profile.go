// Package profile reads what the launches of one binary say about it.
package profile

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
	"github.com/drduh/mess/internal/tally"
)

// Profile is one binary: its file and how it gets started.
type Profile struct {
	Launches int `json:"launches"`

	// The file as of the most recent launch.
	Path   string        `json:"path"`
	File   bool          `json:"file"`
	CDHash string        `json:"cdhash,omitempty"`
	Builds int           `json:"builds"` // distinct cdhashes
	Hashes []Build       `json:"hashes"` // builds seen, newest first
	Size   int64         `json:"size,omitempty"`
	MTime  time.Time     `json:"mtime,omitzero"`
	Birth  time.Time     `json:"birth,omitzero"`
	Owner  uint32        `json:"owner"`
	Mode   uint32        `json:"mode,omitempty"`
	Flags  uint32        `json:"flags,omitempty"`
	CS     uint32        `json:"cs"`
	Archs  []tally.Count `json:"archs"`

	// Bundles are the bundles the executable sits inside.
	Bundles []classify.Bundle `json:"bundles,omitempty"`
	PartOf  string            `json:"partOf,omitempty"`

	// How it gets started.
	Typed    int           `json:"typed"`    // launches with a terminal attached
	Remote   int           `json:"remote"`   // launches inside an inbound ssh session
	Sudo     int           `json:"sudo"`     // launches under sudo
	Sessions int           `json:"sessions"` // distinct sessions launched in
	Logins   []tally.Count `json:"logins"`   // login identity behind the launches
	Shifts   []tally.Count `json:"shifts"`   // uid changed across the exec
	Apps     []tally.Count `json:"apps"`     // app it ran under, from __CFBundleIdentifier
	Jobs     []tally.Count `json:"jobs"`     // launchd job, from XPC_SERVICE_NAME
	Dirs     []tally.Count `json:"dirs"`     // working directories
	Injected []tally.Count `json:"injected"` // DYLD_ and LD_ variables: a library forced into the process
	Proxies  []tally.Count `json:"proxies"`  // where traffic was sent, from *_proxy variables
	Env      []tally.Count `json:"env"`      // startup files and interpreter options
}

// Build is one cdhash the binary has had, and when it was seen with it.
type Build struct {
	CDHash string    `json:"cdhash"`
	Size   int64     `json:"size"`
	N      int       `json:"n"`
	First  time.Time `json:"first"`
	Last   time.Time `json:"last"`
}

var attribution = map[string]bool{
	"__CFBundleIdentifier": true,
	"XPC_SERVICE_NAME":     true,
	"SUDO_UID":             true,
	"SSH_CONNECTION":       true,
	"SSH_CLIENT":           true,
}

// Of is the profile of the binary with this command name; nil if none launched.
func Of(events []event.Event, name string) *Profile {
	var p Profile
	var latest time.Time
	hashes, archs, logins, shifts := tally.Counter{}, tally.Counter{}, tally.Counter{}, tally.Counter{}
	builds := map[string]*Build{}
	apps, jobs, dirs := tally.Counter{}, tally.Counter{}, tally.Counter{}
	injected, proxies, env := tally.Counter{}, tally.Counter{}, tally.Counter{}
	sessions := map[int]bool{}

	for _, e := range events {
		t := e.Target
		if !t.Known() || classify.Command(t.Path) != name {
			continue
		}
		p.Launches++

		if e.TTY != "" {
			p.Typed++
		}

		if e.SID != 0 {
			sessions[e.SID] = true
		}

		if uid, ok := e.Audit(); ok {
			logins.Add(fmt.Sprintf("uid %d", uid))
		}

		if t.UID != e.UID {
			shifts.Add(fmt.Sprintf("%d to %d", e.UID, t.UID))
		}

		if a := classify.Arch(e.CPU); a != "" {
			archs.Add(a)
		}

		if e.CWD != "" && e.CWD != "/" {
			dirs.Add(e.CWD)
		}

		proxied := map[string]bool{}

		for _, kv := range e.Env {
			k, v, _ := strings.Cut(kv, "=")
			switch k {
			case "__CFBundleIdentifier":
				apps.Add(v)
			case "XPC_SERVICE_NAME":
				jobs.Add(classify.Template([]string{v}))
			case "SSH_CONNECTION", "SSH_CLIENT":
				p.Remote++
			case "SUDO_UID":
				p.Sudo++
			default:
				switch {
				case attribution[k]:
				case strings.HasPrefix(k, "DYLD_") || strings.HasPrefix(k, "LD_"):
					injected.Add(kv)
				case strings.HasSuffix(strings.ToLower(k), "_proxy"):
					if !proxied[v] {
						proxied[v] = true
						proxies.Add(v)
					}
				default:
					env.Add(kv)
				}
			}
		}

		if t.CDHash != "" {
			hashes.Add(t.CDHash)
			b := builds[t.CDHash]
			if b == nil {
				b = &Build{CDHash: t.CDHash, Size: t.Size, First: e.Time, Last: e.Time}
				builds[t.CDHash] = b
			}
			b.N++

			if e.Time.Before(b.First) {
				b.First = e.Time
			}

			if e.Time.After(b.Last) {
				b.Last = e.Time
			}
		}

		if !e.Time.Before(latest) {
			latest = e.Time
			p.Path = t.Path
			p.File = t.CDHash != "" || t.Size != 0
			p.CDHash, p.Size, p.MTime, p.Birth = t.CDHash, t.Size, t.MTime, t.Birth
			p.Owner, p.Mode, p.Flags, p.CS = t.Owner, t.Mode, t.Flags, t.CS
		}
	}

	if p.Launches == 0 {
		return nil
	}

	p.Bundles = classify.Bundles(p.Path)
	p.PartOf = classify.PartOf(p.Path)
	p.Builds = len(hashes)
	p.Hashes = make([]Build, 0, len(builds))

	for _, b := range builds {
		p.Hashes = append(p.Hashes, *b)
	}

	sort.Slice(p.Hashes, func(i, j int) bool { return p.Hashes[i].Last.After(p.Hashes[j].Last) })

	p.Sessions = len(sessions)
	p.Archs = archs.Top(4)
	p.Logins = logins.Top(6)
	p.Shifts = shifts.Top(6)
	p.Apps = apps.Top(6)
	p.Jobs = jobs.Top(6)
	p.Dirs = dirs.Top(5)
	p.Injected = injected.Top(8)
	p.Proxies = proxies.Top(4)
	p.Env = env.Top(8)

	return &p
}
