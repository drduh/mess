// Binary endpoints.
package server

import (
	"net/http"
	"strconv"
	"time"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
	"github.com/drduh/mess/internal/processing"
	"github.com/drduh/mess/internal/profile"
	"github.com/drduh/mess/internal/sessions"
)

// binaries is the node list plus the window its activity strips span.
type binaries struct {
	Nodes   []*processing.Node `json:"nodes"`
	Start   time.Time          `json:"start"`
	End     time.Time          `json:"end"`
	Buckets int                `json:"buckets"`
}

// detail is one binary with its neighbours, activity and samples.
type detail struct {
	Node     *processing.Node   `json:"node"`
	Parents  []processing.Count `json:"parents"`
	Children []processing.Count `json:"children"`
	Activity activity           `json:"activity"`
	Samples  []event.Event      `json:"samples"`

	Cadence *processing.Cadence `json:"cadence"`
	Signals []string            `json:"signals"`
	Profile *profile.Profile    `json:"profile"`

	// what tends to run just before
	Preceded []profile.Precede `json:"preceded"`

	// who is responsible for the launches
	Requesters []processing.Requester `json:"requesters"`
	SelfMade   int                    `json:"selfMade"`
	Unnamed    int                    `json:"unnamed"`
}

// activity is a track drawn against the whole window.
type activity struct {
	Start   time.Time        `json:"start"`
	End     time.Time        `json:"end"`
	Buckets int              `json:"buckets"`
	Track   processing.Track `json:"track"`
}

// terminals is the session list plus how many sessions had no terminal.
type terminals struct {
	Sessions []sessions.Session `json:"sessions"`
	Machine  int                `json:"machine"`
}

// sessionDetail is one session and its events placed in their tree.
type sessionDetail struct {
	Session sessions.Session  `json:"session"`
	Events  []sessions.Placed `json:"events"`
}

func (s *Server) handleNodes(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	writeJSON(w, binaries{
		Nodes:   d.graph.Summaries(),
		Start:   d.timeline.Start,
		End:     d.timeline.End,
		Buckets: strips,
	})
}

func (s *Server) handleNode(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	name := r.URL.Query().Get("name")
	node := d.graph.Nodes[name]
	if node == nil {
		http.Error(w, "no binary named "+name+" in this capture", http.StatusNotFound)
		return
	}

	matches := func(e event.Event) bool {
		return classify.Command(e.Path) == name || classify.Command(e.Image()) == name
	}
	who, self, unnamed := processing.Responsible(d.events, name, 4)

	writeJSON(w, detail{
		Node:     node,
		Parents:  d.graph.ParentsOf(name, 12),
		Children: d.graph.ChildrenOf(name, 12),
		Activity: activity{
			Start:   d.timeline.Start,
			End:     d.timeline.End,
			Buckets: d.timeline.Buckets,
			Track: processing.TrackOf(d.events, name,
				d.timeline.Start, d.timeline.End, d.timeline.Buckets, matches),
		},
		Samples:  samples(d, matches, 15),
		Cadence:  d.rhythmOf[name],
		Signals:  d.report.NamedIn(name),
		Profile:  profile.Of(d.events, name),
		Preceded: profile.Preceded(d.events, name, 3),

		Requesters: who,
		SelfMade:   self,
		Unnamed:    unnamed,
	})
}

func (s *Server) handleOrigins(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	writeJSON(w, d.graph.Origins)
}

// handleLabels serves the static classification tables.
func (s *Server) handleLabels(w http.ResponseWriter, r *http.Request) {
	roles, cats := classify.Labels()
	writeJSON(w, map[string]any{
		"roles":      roles,
		"categories": cats,
		"vocabulary": classify.Vocabulary,
		"system":     classify.SystemPrefixes(),
		"bits":       classify.BitTables(),
		"bundles":    classify.BundleWords(),
		"notes":      classify.TagNotes(),
	})
}

// samples returns the newest events matching keep.
func samples(d *derived, keep func(event.Event) bool, limit int) []event.Event {
	out := make([]event.Event, 0, limit)
	for _, i := range d.newest {
		if len(out) == limit {
			break
		}

		if keep(d.events[i]) {
			out = append(out, d.events[i])
		}
	}

	return out
}

// accounts is the user list plus the window its activity counts span.
type accounts struct {
	Users   []*processing.User `json:"users"`
	Start   time.Time          `json:"start"`
	End     time.Time          `json:"end"`
	Buckets int                `json:"buckets"`
}

// userDetail is one uid plus a few of its events.
type userDetail struct {
	User    *processing.User `json:"user"`
	Samples []event.Event    `json:"samples"`
}

func (s *Server) handleUsers(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	writeJSON(w, accounts{
		Users:   d.users,
		Start:   d.timeline.Start,
		End:     d.timeline.End,
		Buckets: strips,
	})
}

func (s *Server) handleUser(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	raw := r.URL.Query().Get("uid")

	uid, ok := event.ParseUID(raw)
	if !ok {
		http.Error(w, "uid must be a number", http.StatusBadRequest)
		return
	}

	for _, u := range d.users {
		if u.UID == uid {
			writeJSON(w, userDetail{
				User:    u,
				Samples: samples(d, func(e event.Event) bool { return e.UID == uid }, 15),
			})
			return
		}
	}

	http.Error(w, "no uid "+raw+" in this capture", http.StatusNotFound)
}

func (s *Server) handleSessions(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	writeJSON(w, terminals{Sessions: d.sessions, Machine: d.machine})
}

func (s *Server) handleSession(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	raw := r.URL.Query().Get("id")

	id, err := strconv.Atoi(raw)
	if err != nil {
		http.Error(w, "id must be a number", http.StatusBadRequest)
		return
	}

	for _, sess := range d.sessions {
		if sess.ID == id {
			writeJSON(w, sessionDetail{Session: sess, Events: sessions.Tree(d.events, id)})
			return
		}
	}

	http.Error(w, "no session "+raw+" in this window", http.StatusNotFound)
}

// handleSigning folds the capture into team, signing id and binary, by launches.
func (s *Server) handleSigning(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	writeJSON(w, processing.ShareBy(d.events, r.URL.Query().Get("by")))
}

// signers is the two ways an identity can be grouped.
type signers struct {
	Teams   []*processing.Signer `json:"teams"`
	Signs   []*processing.Signer `json:"signs"`
	Started processing.Mix       `json:"started"`
}

func (s *Server) handleSigners(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	writeJSON(w, signers{
		Teams:   d.signers.TeamList(),
		Signs:   d.signers.SignList(),
		Started: processing.StartedMix(d.events),
	})
}

// signerDetail is one identity with its activity and recent events.
type signerDetail struct {
	Signer   *processing.Signer `json:"signer"`
	Activity activity           `json:"activity"`
	Samples  []event.Event      `json:"samples"`
}

func (s *Server) handleSigner(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	team := r.URL.Query().Get("team")
	sign := r.URL.Query().Get("sign")

	found := d.signers.Lookup(team, sign)
	if found == nil {
		http.Error(w, "no signing identity matching that request", http.StatusNotFound)
		return
	}

	matches := found.Carries
	writeJSON(w, signerDetail{
		Signer: found,
		Activity: activity{
			Start:   d.timeline.Start,
			End:     d.timeline.End,
			Buckets: d.timeline.Buckets,
			Track: processing.TrackOf(d.events, found.Key,
				d.timeline.Start, d.timeline.End, d.timeline.Buckets, matches),
		},
		Samples: samples(d, matches, 15),
	})
}

// processTree is the window's parentage, folded by name.
type processTree struct {
	processing.ProcTree
	Start time.Time `json:"start"`
	End   time.Time `json:"end"`
}

func (s *Server) handleProcesses(w http.ResponseWriter, r *http.Request) {
	_, d, _ := s.view(r)
	writeJSON(w, processTree{ProcTree: d.proctree, Start: d.timeline.Start, End: d.timeline.End})
}
