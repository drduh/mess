// Package overview assembles the primary report page.
package overview

import (
	"sort"
	"strings"
	"time"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
	"github.com/drduh/mess/internal/processing"
	"github.com/drduh/mess/internal/sessions"
	"github.com/drduh/mess/internal/tally"
)

type Overview struct {
	Health  Health         `json:"health"`
	People  People         `json:"people"`
	Started processing.Mix `json:"started"`
	Actors  Actors         `json:"actors"`
	Apps    []tally.Count  `json:"apps"`
	Vendors []Vendor       `json:"vendors"`
	Arrived []Newcomer     `json:"arrived"`
	Changed []Changed      `json:"changed"`
}

type Health struct {
	Events     int      `json:"events"`
	WithTarget int      `json:"withTarget"`
	Files      int      `json:"files"`
	Hosts      []string `json:"hosts"`
	Runs       int      `json:"runs"`
	Dropped    int      `json:"dropped"`
	Sequenced  int      `json:"sequenced"`
	Bad        int      `json:"bad"`
}

type People struct {
	Sessions  int           `json:"sessions"`
	Commands  int           `json:"commands"`
	Root      int           `json:"root"`
	Remote    int           `json:"remote"`
	RootBy    []tally.Count `json:"rootBy"`
	Terminals []tally.Count `json:"terminals"`
	Latest    *Latest       `json:"latest"`
}

type Latest struct {
	Time   time.Time `json:"time"`
	Image  string    `json:"image"`
	Cmd    []string  `json:"cmd"`
	Script string    `json:"script,omitempty"`
	SID    int       `json:"sid"`
	UID    uint32    `json:"uid"`
	TTY    string    `json:"tty"`
}

type Actors struct {
	Person int `json:"person"`
	App    int `json:"app"`
	System int `json:"system"`
}

type Vendor struct {
	Team  string `json:"team"`
	Label string `json:"label"`
	N     int    `json:"n"`
}

type Newcomer struct {
	Name  string    `json:"name"`
	Kind  string    `json:"kind"`
	First time.Time `json:"first"`
	N     int       `json:"n"`
}

type Changed struct {
	Name   string    `json:"name"`
	Builds int       `json:"builds"`
	Since  time.Time `json:"since"`
}

// Summarise builds the overview.
func Summarise(events []event.Event, list []sessions.Session, g *processing.Graph, files []string, bad int) Overview {
	var o Overview
	o.Health = health(events, files)
	o.Health.Bad = bad
	o.People = people(events, list)
	o.Started = processing.StartedMix(events)

	apps, vendors := tally.Counter{}, map[string]*vendorAcc{}
	hashes := map[string]map[string]time.Time{}
	for _, e := range events {
		switch processing.Actor(e) {
		case "person":
			o.Actors.Person++
		case "app":
			o.Actors.App++
		default:
			o.Actors.System++
		}

		for _, kv := range e.Env {
			if v, ok := strings.CutPrefix(kv, "__CFBundleIdentifier="); ok {
				apps.Add(v)
			}
		}

		t := e.Target
		if !t.Known() {
			continue
		}

		if !t.Sys && t.Team != "" {
			v := vendors[t.Team]
			if v == nil {
				v = &vendorAcc{labels: tally.Counter{}}
				vendors[t.Team] = v
			}
			v.n++

			if name := classify.Vendor(t.Path, t.Sign); name != "" {
				v.labels.Add(name)
			}
		}

		if t.CDHash != "" {
			name := classify.Command(t.Path)
			if hashes[name] == nil {
				hashes[name] = map[string]time.Time{}
			}

			if first, seen := hashes[name][t.CDHash]; !seen || e.Time.Before(first) {
				hashes[name][t.CDHash] = e.Time
			}
		}
	}

	o.Apps = apps.Top(10)
	o.Vendors = []Vendor{}

	for team, v := range vendors {
		label := team
		if top := v.labels.Top(1); len(top) > 0 && top[0].Key != "" {
			label = top[0].Key
		}

		o.Vendors = append(o.Vendors, Vendor{Team: team, Label: label, N: v.n})
	}

	sort.Slice(o.Vendors, func(i, j int) bool {
		if o.Vendors[i].N != o.Vendors[j].N {
			return o.Vendors[i].N > o.Vendors[j].N
		}

		return o.Vendors[i].Team < o.Vendors[j].Team
	})

	o.Changed = []Changed{}
	for name, seen := range hashes {
		if len(seen) < 2 {
			continue
		}

		var newest time.Time
		for _, first := range seen {
			if first.After(newest) {
				newest = first
			}
		}

		o.Changed = append(o.Changed, Changed{Name: name, Builds: len(seen), Since: newest})
	}

	sort.Slice(o.Changed, func(i, j int) bool { return o.Changed[i].Since.After(o.Changed[j].Since) })
	start, end := span(events)
	o.Arrived = arrivals(g, start, end)

	return o
}

type vendorAcc struct {
	n      int
	labels tally.Counter
}

// health reads the capture integrity.
func health(events []event.Event, files []string) Health {
	h := Health{Events: len(events), Files: len(files), Hosts: []string{}}
	hosts := map[string]bool{}
	for _, f := range files {
		if host := event.HostOf(f); host != "" && !hosts[host] {
			hosts[host] = true
			h.Hosts = append(h.Hosts, host)
		}
	}
	sort.Strings(h.Hosts)

	for _, e := range events {
		if e.Target.Known() {
			h.WithTarget++
		}
	}
	h.Runs, h.Dropped, h.Sequenced = processing.Coverage(events)

	return h
}

// span is the earliest and latest event time, for placing arrivals.
func span(events []event.Event) (start, end time.Time) {
	for i, e := range events {
		if i == 0 || e.Time.Before(start) {
			start = e.Time
		}

		if i == 0 || e.Time.After(end) {
			end = e.Time
		}
	}

	return start, end
}

// people sums the sessions and finds the most recent typed command.
func people(events []event.Event, list []sessions.Session) People {
	p := People{RootBy: []tally.Count{}, Terminals: []tally.Count{}}
	terminals, rootBy := tally.Counter{}, tally.Counter{}

	for _, s := range list {
		p.Sessions++
		p.Commands += s.Commands
		p.Root += s.Root

		if s.Remote {
			p.Remote++
		}

		if s.App != "" {
			terminals.Add(s.App)
		}
	}

	for _, e := range events {
		if e.TTY != "" && e.UID == 0 {
			if uid, ok := e.Audit(); ok {
				rootBy.Add(classify.UIDKey(uint32(uid)))
			}
		}
	}

	p.Terminals = terminals.Top(6)
	p.RootBy = rootBy.Top(6)
	p.Latest = latestTyped(events, list)

	return p
}

// latestTyped is the last command typed at a prompt in the most recently active session.
func latestTyped(events []event.Event, list []sessions.Session) *Latest {
	var newest *sessions.Session
	for i := range list {
		if newest == nil || list[i].End.After(newest.End) {
			newest = &list[i]
		}
	}

	if newest == nil {
		return nil
	}

	tree := sessions.Tree(events, newest.ID)
	typed := func(se sessions.Placed) bool {
		return se.Chain == 0 && se.Via == "" && classify.Role(classify.Command(se.Path)) == "shell"
	}
	level := -1

	for _, se := range tree {
		if typed(se) && (level < 0 || se.Depth < level) {
			level = se.Depth
		}
	}

	var pick *sessions.Placed
	for i := range tree {
		if typed(tree[i]) && tree[i].Depth == level {
			pick = &tree[i]
		}
	}

	if pick == nil {
		return nil
	}

	return &Latest{
		Time:   pick.Time,
		Image:  pick.Image(),
		Cmd:    pick.Cmd,
		Script: pick.Script,
		SID:    pick.SID,
		UID:    pick.UID,
		TTY:    pick.TTY,
	}
}

// arrivals lists binaries first seen in the last fifth of the capture, newest first.
func arrivals(g *processing.Graph, start, end time.Time) []Newcomer {
	out := []Newcomer{}
	if g == nil || end.Sub(start) <= 0 {
		return out
	}

	cut := start.Add(time.Duration(float64(end.Sub(start)) * 0.8))
	for _, n := range g.Nodes {
		if n.AsImage > 0 && n.First.After(cut) {
			out = append(out, Newcomer{
				Name:  n.Name,
				Kind:  n.Kind,
				First: n.First,
				N:     n.AsCaller + n.AsImage,
			})
		}
	}

	sort.Slice(out, func(i, j int) bool {
		if !out[i].First.Equal(out[j].First) {
			return out[i].First.After(out[j].First)
		}
		return out[i].Name < out[j].Name
	})

	if len(out) > 12 {
		out = out[:12]
	}

	return out
}
