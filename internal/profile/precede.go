package profile

import (
	"sort"
	"time"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
)

// Precede is one program that tends to run just before this binary.
type Precede struct {
	Name     string  `json:"name"`
	Launches int     `json:"launches"`
	Share    float64 `json:"share"`
	Lift     float64 `json:"lift"`
	Median   float64 `json:"median"`
}

const (
	// How far back a launch looks.
	precedeWindow = 5 * time.Second

	// precedeShare is the share of launches a candidate must precede.
	precedeShare = 0.6
	precedeLift  = 2.0

	// precedeFloor is how many launches a share needs to be a pattern.
	precedeFloor = 2
)

// Preceded reports what tends to run shortly before the named binary, strongest first.
func Preceded(events []event.Event, name string, top int) []Precede {
	var mine []int
	for i, e := range events {
		if e.Target.Known() && classify.Command(e.Target.Path) == name {
			mine = append(mine, i)
		}
	}
	if len(mine) < precedeFloor {
		return nil
	}

	all := make([]int, 0, len(events))
	for i := range events {
		all = append(all, i)
	}
	base := before(events, all, name)
	mineCount := before(events, mine, name)

	out := make([]Precede, 0, len(mineCount))
	for who, hits := range mineCount {
		share := float64(len(hits)) / float64(len(mine))
		if share < precedeShare {
			continue
		}
		baseShare := float64(len(base[who])) / float64(len(all))
		lift := share / maxFloat(baseShare, 1e-9)
		if lift < precedeLift {
			continue
		}
		out = append(out, Precede{
			Name:     who,
			Launches: len(hits),
			Share:    share,
			Lift:     lift,
			Median:   median(hits),
		})
	}

	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Share != out[j].Share {
			return out[i].Share > out[j].Share
		}
		return out[i].Lift > out[j].Lift
	})

	if top > 0 && len(out) > top {
		out = out[:top]
	}

	return out
}

// before collects the lead times it was seen ahead of each launch.
func before(events []event.Event, at []int, self string) map[string][]float64 {
	out := map[string][]float64{}
	for _, i := range at {
		e := events[i]
		if !e.Target.Known() {
			continue
		}

		cut := e.Time.Add(-precedeWindow)
		seen := map[string]float64{}
		for j := i - 1; j >= 0; j-- {
			p := events[j]
			if p.Time.Before(cut) {
				break
			}

			if p.PID == e.PID {
				continue
			}

			who := classify.Command(p.Image())
			if who == self || who == "xpcproxy" {
				continue
			}

			if _, had := seen[who]; !had {
				seen[who] = e.Time.Sub(p.Time).Seconds()
			}
		}

		for who, lead := range seen {
			out[who] = append(out[who], lead)
		}
	}

	return out
}

func median(v []float64) float64 {
	if len(v) == 0 {
		return 0
	}

	s := append([]float64(nil), v...)
	sort.Float64s(s)
	if len(s)%2 == 1 {
		return s[len(s)/2]
	}

	return (s[len(s)/2-1] + s[len(s)/2]) / 2
}

func maxFloat(a, b float64) float64 {
	if a > b {
		return a
	}

	return b
}
