package processing

import (
	"github.com/drduh/mess/internal/event"
)

func Coverage(events []event.Event) (runs, dropped, sequenced int) {
	sequenced = seqWalk(events,
		func(_, _ event.Event, lost int) { dropped += lost },
		func(event.Event, bool) { runs++ })
	return runs, dropped, sequenced
}

// seqWalk visits each sequenced event in time order, reports gaps and runs.
func seqWalk(events []event.Event, gap func(prev, cur event.Event, lost int), run func(cur event.Event, first bool)) int {
	return event.SeqWalk(events, gap, run)
}
