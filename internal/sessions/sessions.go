// Package sessions recovers terminal activity.
package sessions

import (
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
	"github.com/drduh/mess/internal/tally"
)

// Session is one terminal window worth of activity.
type Session struct {
	ID       int           `json:"id"`
	TTY      string        `json:"tty"`
	UID      uint32        `json:"uid"`
	UIDs     []tally.Count `json:"uids"`
	App      string        `json:"app"` // from __CFBundleIdentifier
	Remote   bool          `json:"remote"`
	Start    time.Time     `json:"start"`
	End      time.Time     `json:"end"`
	Events   int           `json:"events"`
	Commands int           `json:"commands"` // execs made by a shell
	Root     int           `json:"root"`     // execs made by a root process
	Images   []tally.Count `json:"images"`   // what commands ran

	// Buckets is how busy the window was.
	Buckets []int `json:"buckets,omitempty"`
}

// Span is the stretch of wall clock the buckets cover.
type Span struct {
	Start   time.Time `json:"start"`
	End     time.Time `json:"end"`
	Buckets int       `json:"buckets"`
}

// Placed is one event placed in its session tree.
type Placed struct {
	event.Event

	// Depth is how many processes deep the exec sat; a command typed at the prompt is 0.
	Depth int `json:"depth"`

	// Chain counts execs in one pid: 0 starts the process, 1 and up change its image.
	Chain int `json:"chain"`

	// Via is how a parent never execd was crossed: subshell or fork.
	Via string `json:"via,omitempty"`
}

// GanttBuckets is how many slots a lane is divided into.
const GanttBuckets = 120

// Bucket fills each session activity across one shared axis.
func Bucket(list []Session, events []event.Event) Span {
	span := Span{Buckets: GanttBuckets}

	for _, e := range events {
		if span.Start.IsZero() || e.Time.Before(span.Start) {
			span.Start = e.Time
		}

		if e.Time.After(span.End) {
			span.End = e.Time
		}
	}

	width := span.End.Sub(span.Start)
	if width <= 0 {
		return span
	}

	at := func(t time.Time) int {
		i := int(float64(t.Sub(span.Start)) / float64(width) * float64(GanttBuckets))
		if i < 0 {
			return 0
		}

		if i >= GanttBuckets {
			return GanttBuckets - 1
		}

		return i
	}

	index := map[int]int{}
	for i := range list {
		list[i].Buckets = make([]int, GanttBuckets)
		index[list[i].ID] = i
	}

	for _, e := range events {
		if i, ok := index[e.SID]; ok {
			list[i].Buckets[at(e.Time)]++
		}
	}

	return span
}

// Group groups events into terminal sessions, newest first, and counts those without one.
func Group(events []event.Event) (list []Session, machine int) {
	counts := map[int]int{}
	for i := range events {
		if events[i].SID != 0 {
			counts[events[i].SID]++
		}
	}

	byID := make(map[int][]int32, len(counts))
	for id, n := range counts {
		byID[id] = make([]int32, 0, n)
	}

	for i := range events {
		if id := events[i].SID; id != 0 {
			byID[id] = append(byID[id], int32(i))
		}
	}

	list = []Session{}

	for id, idx := range byID {
		s, ok := summarise(id, events, idx)
		if !ok {
			machine++
			continue
		}

		list = append(list, s)
	}

	sort.Slice(list, func(i, j int) bool {
		if !list[i].Start.Equal(list[j].Start) {
			return list[i].Start.After(list[j].Start)
		}
		return list[i].ID > list[j].ID
	})

	return list, machine
}

// summarise reads one session events.
func summarise(id int, events []event.Event, idx []int32) (s Session, ok bool) {
	s.ID = id
	s.Start, s.End = events[idx[0]].Time, events[idx[0]].Time
	uids, logins, apps, images := tally.Counter{}, tally.Counter{}, tally.Counter{}, tally.Counter{}

	for _, at := range idx {
		e := &events[at]
		s.Events++

		if e.Time.Before(s.Start) {
			s.Start = e.Time
		}

		if e.Time.After(s.End) {
			s.End = e.Time
		}

		if e.TTY != "" && s.TTY == "" {
			s.TTY = e.TTY
		}

		uids.Add(classify.UIDKey(e.UID))
		if uid, known := e.Audit(); known {
			logins.Add(itoa(int(uid)))
		}

		if classify.Role(classify.Command(e.Path)) == "shell" {
			s.Commands++
		}

		if e.UID == 0 {
			s.Root++
		}

		images.Add(classify.Command(e.Image()))

		for _, kv := range e.Env {
			k, v, _ := strings.Cut(kv, "=")
			switch k {
			case "__CFBundleIdentifier":
				apps.Add(v)
			case "SSH_CONNECTION", "SSH_CLIENT":
				s.Remote = true
			}
		}
	}

	if s.TTY == "" && !s.Remote {
		return s, false
	}

	s.UIDs = uids.Top(6)
	s.Images = images.Top(8)

	if top := logins.Top(1); len(top) > 0 {
		s.UID, _ = event.ParseUID(top[0].Key)
	} else if top := uids.Top(1); len(top) > 0 {
		s.UID, _ = event.ParseUID(top[0].Key)
	}

	if top := apps.Top(1); len(top) > 0 {
		s.App = top[0].Key
	}

	return s, true
}

// Tree returns one session events in order, each placed in its tree.
func Tree(events []event.Event, id int) []Placed {
	evs := []event.Event{}
	for _, e := range events {
		if e.SID == id {
			evs = append(evs, e)
		}
	}
	sort.SliceStable(evs, func(i, j int) bool { return evs[i].Time.Before(evs[j].Time) })

	depth, via := depths(evs)
	least := 0

	if len(depth) > 0 {
		least = 1 << 30
		for _, d := range depth {
			if d < least {
				least = d
			}
		}
	}

	out := make([]Placed, 0, len(evs))
	seen := map[int]int{}

	for _, e := range evs {
		out = append(out, Placed{
			Event: e,
			Depth: depth[e.PID] - least,
			Chain: seen[e.PID],
			Via:   via[e.PID],
		})
		seen[e.PID]++
	}

	return out
}

// depths places each pid one below the parent the capture also saw exec.
func depths(evs []event.Event) (depth map[int]int, via map[int]string) {
	parent := map[int]int{}
	caller := map[int]string{}
	first := map[int]time.Time{}
	images := map[int]map[string]bool{}

	for _, e := range evs {
		if _, ok := parent[e.PID]; !ok {
			parent[e.PID] = e.PPID
			caller[e.PID] = e.Path
			first[e.PID] = e.Time
			images[e.PID] = map[string]bool{}
		}

		images[e.PID][classify.Command(e.Image())] = true
	}

	viaPid := map[int]string{}
	stand := map[int]int{}
	for pid, pp := range parent {
		if _, known := parent[pp]; known {
			continue
		}

		want := classify.Command(caller[pid])
		best, found := 0, false

		for cand := range parent {
			if cand == pid || !images[cand][want] || first[cand].After(first[pid]) {
				continue
			}

			if !found || first[cand].Before(first[best]) {
				best, found = cand, true
			}
		}

		if found {
			stand[pid] = best
			if classify.Role(want) == "shell" {
				viaPid[pid] = "subshell"
			} else {
				viaPid[pid] = "fork"
			}
		}
	}

	depth = map[int]int{}

	var place func(pid, hops int) int
	place = func(pid, hops int) int {
		if d, ok := depth[pid]; ok {
			return d
		}

		d := 0
		if hops < 64 {
			if pp := parent[pid]; pp != pid {
				if _, known := parent[pp]; known {
					d = place(pp, hops+1) + 1
				} else if s, ok := stand[pid]; ok && s != pid {
					d = place(s, hops+1) + 2
				}
			}
		}

		depth[pid] = d

		return d
	}

	for pid := range parent {
		place(pid, 0)
	}

	return depth, viaPid
}

func itoa(n int) string { return strconv.Itoa(n) }
