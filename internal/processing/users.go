package processing

import (
	"time"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
	"github.com/drduh/mess/internal/tally"
)

// User is everything one uid did in the capture.
type User struct {
	UID     uint32    `json:"uid"`
	Kind    string    `json:"kind"` // root, person or service
	Events  int       `json:"events"`
	Root    bool      `json:"root"`
	First   time.Time `json:"first"`
	Last    time.Time `json:"last"`
	Callers []Count   `json:"callers"` // binaries that called exec as this uid
	Images  []Count   `json:"images"`  // what those calls started
	Signers []Count   `json:"signers"`
	NonSys  int       `json:"nonSys"` // calls from non-platform binaries

	// Only lists the binaries no other account ran.
	Only []Count `json:"only"`

	// Counts is activity per bucket across the capture, one axis per account.
	Counts []int `json:"counts"`
	Peak   int   `json:"peak"`
}

// Users groups the events by uid, busiest first.
func Users(events []event.Event) []*User {
	byUID := map[uint32]*User{}
	ranBy := map[string]map[uint32]bool{}
	callers := map[uint32]tally.Counter{}
	images := map[uint32]tally.Counter{}
	signers := map[uint32]tally.Counter{}

	names := newLabeller()
	for i := range events {
		e := &events[i]
		u := byUID[e.UID]
		if u == nil {
			u = &User{
				UID:   e.UID,
				Kind:  classify.Account(e.UID),
				Root:  e.UID == 0,
				First: e.Time,
				Last:  e.Time,
			}
			byUID[e.UID] = u
			callers[e.UID] = tally.Counter{}
			images[e.UID] = tally.Counter{}
			signers[e.UID] = tally.Counter{}
		}

		u.Events++
		if !e.Sys {
			u.NonSys++
		}

		if e.Time.Before(u.First) {
			u.First = e.Time
		}

		if e.Time.After(u.Last) {
			u.Last = e.Time
		}

		name := classify.Command(e.Path)
		callers[e.UID].Add(name)

		if ranBy[name] == nil {
			ranBy[name] = map[uint32]bool{}
		}
		ranBy[name][e.UID] = true

		images[e.UID].Add(classify.Command(e.Image()))
		signers[e.UID].Add(names.caller(e))
	}

	out := make([]*User, 0, len(byUID))
	for uid, u := range byUID {
		u.Callers = callers[uid].Top(12)
		only := []Count{}

		for name, n := range callers[uid] {
			if len(ranBy[name]) == 1 {
				only = append(only, Count{Key: name, N: n})
			}
		}
		u.Only = tally.SortTop(only, 12)
		u.Images = images[uid].Top(12)
		u.Signers = signers[uid].Top(12)
		out = append(out, u)
	}

	for i := 1; i < len(out); i++ {
		for j := i; j > 0; j-- {
			a, b := out[j-1], out[j]
			if a.Events > b.Events || (a.Events == b.Events && a.UID < b.UID) {
				break
			}

			out[j-1], out[j] = b, a
		}
	}

	return out
}

// UserActivity fills each account per-bucket counts across the whole capture span.
func UserActivity(users []*User, events []event.Event, start, end time.Time, buckets int) {
	if buckets < 1 || len(users) == 0 {
		return
	}

	span := end.Sub(start)
	if span <= 0 {
		span = time.Second
	}

	index := bucketer(start, span, buckets)
	rows := make(map[uint32]*User, len(users))
	for _, u := range users {
		u.Counts = make([]int, buckets)
		rows[u.UID] = u
	}

	for _, e := range events {
		if u := rows[e.UID]; u != nil {
			u.Counts[index(e.Time)]++
		}
	}

	for _, u := range users {
		for _, c := range u.Counts {
			if c > u.Peak {
				u.Peak = c
			}
		}
	}
}
