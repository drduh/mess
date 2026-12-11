package processing

import (
	"strings"
	"time"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
	"github.com/drduh/mess/internal/tally"
)

// Signer is every event that carried one team/signing id.
type Signer struct {
	Key   string `json:"key"`
	Kind  string `json:"kind"`
	Label string `json:"label"`

	Events int `json:"events"`

	Attended int       `json:"attended"`
	Launches int       `json:"launches"`
	Calls    int       `json:"calls"`
	Platform int       `json:"platform"`
	NoTeam   int       `json:"noTeam"`
	AsRoot   int       `json:"asRoot"`
	First    time.Time `json:"first"`
	Last     time.Time `json:"last"`

	Binaries  []Count `json:"binaries"`
	Paths     []Count `json:"paths"`
	Images    []Count `json:"images"`
	Parents   []Count `json:"parents"`
	UIDs      []Count `json:"uids"`
	Related   []Count `json:"related"`
	Terminals []Count `json:"terminals"`
}

// SignerIndex holds the identities by team id and signing id.
type SignerIndex struct {
	Teams map[string]*Signer
	Signs map[string]*Signer
}

// side is one half of an event, as an identity sees it.
type side struct {
	path, sign, team string
	sys              bool
	uid              uint32
	ok               bool
}

// Mix counts started binaries, by who vouches for them.
type Mix struct {
	Apple    int `json:"apple"`
	Third    int `json:"third"`
	Unsigned int `json:"unsigned"`
	Unknown  int `json:"unknown"`
}

// BuildSigners walks the events and indexes them by signing identity.
func BuildSigners(events []event.Event) *SignerIndex {
	x := &SignerIndex{
		Teams: map[string]*Signer{},
		Signs: map[string]*Signer{},
	}

	parts := map[*Signer]*signerParts{}
	names := classify.NewCache()

	touch := func(m map[string]*Signer, key, kind string, e *event.Event,
		caller, target side, attended bool) {
		s := m[key]
		if s == nil {
			s = &Signer{Key: key, Kind: kind, First: e.Time, Last: e.Time}
			m[key] = s
			parts[s] = newSignerParts()
		}

		p := parts[s]
		s.Events++
		if attended {
			s.Attended++
			if e.TTY != "" {
				p.terminals.Add(e.TTY)
			}
		}

		if e.Time.Before(s.First) {
			s.First = e.Time
		}

		if e.Time.After(s.Last) {
			s.Last = e.Time
		}

		sys, noTeam, root := false, false, false
		for _, sd := range [2]side{caller, target} {
			if !sd.ok {
				continue
			}

			sys = sys || sd.sys
			noTeam = noTeam || sd.team == ""
			root = root || sd.uid == 0
			p.binaries.Add(classify.Command(sd.path))
			p.paths.Add(sd.path)
			p.uids.Add(classify.UIDKey(sd.uid))
			if kind == "team" {
				if sd.sign != "" {
					p.related.Add(sd.sign)
				}
				if name := names.Vendor(sd.path, sd.sign); name != "" {
					p.names.Add(name)
				}
			} else if sd.team != "" {
				p.related.Add(sd.team)
			}
		}

		if sys {
			s.Platform++
		}

		if noTeam {
			s.NoTeam++
		}

		if root {
			s.AsRoot++
		}

		if caller.ok {
			s.Calls++
			p.images.Add(classify.Command(e.Image()))
		}

		if target.ok {
			s.Launches++
			p.parents.Add(classify.Command(e.Path))
		}
	}

	for i := range events {
		e := &events[i]
		c := side{e.Path, e.Sign, e.Team, e.Sys, e.UID, true}
		var t side
		if e.Target.Known() {
			t = side{e.Target.Path, e.Target.Sign, e.Target.Team, e.Target.Sys, e.Target.UID, true}
		}

		attended := Actor(*e) == "person"
		for _, by := range [2]struct {
			into map[string]*Signer
			kind string
			of   func(side) string
		}{
			{x.Teams, "team", func(s side) string { return s.team }},
			{x.Signs, "sign", func(s side) string { return s.sign }},
		} {
			keys, n := twoKeys(by.of(c), keyOf(t, by.of))
			for k := 0; k < n; k++ {
				touch(by.into, keys[k], by.kind, e,
					sideIf(c, by.of(c) == keys[k]), sideIf(t, t.ok && by.of(t) == keys[k]), attended)
			}
		}
	}

	const detail = 12
	for s, p := range parts {
		s.Binaries = p.binaries.Top(detail)
		s.Paths = p.paths.Top(detail)
		s.Images = p.images.Top(detail)
		s.Parents = p.parents.Top(detail)
		s.UIDs = p.uids.Top(detail)
		s.Related = p.related.Top(detail)
		s.Terminals = p.terminals.Top(detail)
		switch s.Kind {
		case "team":
			if top := p.names.Top(1); len(top) > 0 {
				s.Label = top[0].Key
			}
		case "sign":
			s.Label = productOf(s.Key)
		}
	}

	return x
}

// keyOf reads a field of a side that may not be there.
func keyOf(s side, get func(side) string) string {
	if !s.ok {
		return ""
	}

	return get(s)
}

// sideIf is the side when it carries the identity being counted.
func sideIf(s side, ok bool) side {
	if ok {
		return s
	}

	return side{}
}

// twoKeys is the non-empty keys among a and b, once each, in an array.
func twoKeys(a, b string) (keys [2]string, n int) {
	if a != "" {
		keys[0], n = a, 1
	}

	if b != "" && b != a {
		keys[n], n = b, n+1
	}

	return keys, n
}

// Lookup finds an identity by team/signing id.
func (x *SignerIndex) Lookup(team, sign string) *Signer {
	if team != "" {
		return x.Teams[team]
	}

	if sign != "" {
		return x.Signs[sign]
	}

	return nil
}

// Carries reports whether an event carries the identity.
func (s *Signer) Carries(e event.Event) bool {
	if s.Kind == "team" {
		return e.Team == s.Key || (e.Target.Known() && e.Target.Team == s.Key)
	}

	return e.Sign == s.Key || (e.Target.Known() && e.Target.Sign == s.Key)
}

// TeamList returns the vendors, busiest first.
func (x *SignerIndex) TeamList() []*Signer { return sortSigners(x.Teams) }

// SignList returns the signing ids, busiest first.
func (x *SignerIndex) SignList() []*Signer { return sortSigners(x.Signs) }

func sortSigners(m map[string]*Signer) []*Signer {
	ranked := make([]Count, 0, len(m))
	for key, s := range m {
		ranked = append(ranked, Count{Key: key, N: s.Events})
	}
	ranked = tally.SortTop(ranked, len(ranked))

	out := make([]*Signer, 0, len(ranked))
	for _, c := range ranked {
		out = append(out, m[c.Key])
	}

	return out
}

// productOf reads the product out of a signing id,
// e.g. "firefox" from "org.mozilla.firefox"
func productOf(sign string) string {
	parts := strings.Split(sign, ".")
	if len(parts) < 2 || parts[0] == "com" && parts[1] == "apple" {
		return ""
	}

	return strings.ToLower(parts[len(parts)-1])
}

// StartedMix counts what the events started by who vouches for it.
func StartedMix(events []event.Event) Mix {
	var m Mix

	for _, e := range events {
		t := e.Target
		switch {
		case !t.Known():
			m.Unknown++
		case t.Sys:
			m.Apple++
		case t.Team != "":
			m.Third++
		default:
			m.Unsigned++
		}
	}

	return m
}

// signerParts holds the tallies while the index is being built.
type signerParts struct {
	binaries, paths, images, parents, uids, related, names, terminals tally.Counter
}

func newSignerParts() *signerParts {
	return &signerParts{tally.Counter{}, tally.Counter{}, tally.Counter{}, tally.Counter{},
		tally.Counter{}, tally.Counter{}, tally.Counter{}, tally.Counter{}}
}
