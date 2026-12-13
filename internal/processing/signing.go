package processing

import (
	"sort"

	"github.com/drduh/mess/internal/classify"
	"github.com/drduh/mess/internal/event"
)

// Share is one node of the hierarchy.
type Share struct {
	Name     string  `json:"name"`
	Count    int     `json:"count"`
	Tone     string  `json:"tone,omitempty"`
	Children []Share `json:"children,omitempty"`
}

// ShareBy folds the capture into a hierarchy.
func ShareBy(events []event.Event, by string) Share {
	switch by {
	case "category":
		labels := classify.NewMemo()
		return shareOf(events, func(e event.Event, name, path, sign string) (string, string, string) {
			cat := labels.Of(name, path, sign).Category
			if cat == "" {
				cat = "unnamed"
			}

			kind := classify.Kind(name, path)
			if kind == "" {
				kind = "other"
			}

			return cat, kind, "third"
		})
	case "vendor":
		return shareOf(events, func(e event.Event, name, path, sign string) (string, string, string) {
			vendor := classify.Vendor(path, sign)
			if vendor == "" {
				vendor = "unnamed"
			}

			level2 := sign
			if level2 == "" {
				level2 = "unsigned"
			}

			return vendor, level2, "third"
		})
	}

	return SigningShare(events)
}

func teamOf(e event.Event) string {
	if e.Target.Known() {
		return e.Target.Team
	}

	return e.Team
}

// commonest is the tone most launches carry.
func commonest(weight map[string]int, prefix string) string {
	best, most := "third", -1
	for _, tone := range []string{"apple", "third", "adhoc", "unsigned"} {
		if n := weight[prefix+"\x00"+tone]; n > most {
			best, most = tone, n
		}
	}

	return best
}

// shareOf names the two levels above a binary; everything else is counting.
func shareOf(events []event.Event, level func(e event.Event, name, path, sign string) (string, string, string)) Share {
	type key struct{ a, b, name string }
	counts := map[key]int{}
	byTone := map[key]string{}
	weight := map[string]int{}

	for _, e := range events {
		path, sign := e.Image(), e.Sign
		if e.Target.Known() {
			sign = e.Target.Sign
		}

		name := classify.Command(path)
		if name == "" {
			continue
		}

		a, b, _ := level(e, name, path, sign)
		counts[key{a, b, name}]++
		tone := "third"

		switch {
		case e.Target.Known() && e.Target.Sys, !e.Target.Known() && e.Sys:
			tone = "apple"
		case teamOf(e) == "":
			tone = "adhoc"
		}

		byTone[key{a, b, name}] = tone
		weight[a+"\x00"+tone]++
		weight[a+"\x00"+b+"\x00"+tone]++
	}

	group := map[string]map[string]map[string]int{}
	for k, n := range counts {
		if group[k.a] == nil {
			group[k.a] = map[string]map[string]int{}
		}

		if group[k.a][k.b] == nil {
			group[k.a][k.b] = map[string]int{}
		}

		group[k.a][k.b][k.name] += n
	}

	root := Share{Name: "everything"}
	for a, bs := range group {
		node := Share{Name: a, Tone: commonest(weight, a)}
		for b, names := range bs {
			child := Share{Name: b, Tone: commonest(weight, a+"\x00"+b)}
			for name, n := range names {
				child.Children = append(child.Children, Share{
					Name:  name,
					Count: n,
					Tone:  byTone[key{a, b, name}],
				})
				child.Count += n
			}

			sortShares(child.Children)
			node.Children = append(node.Children, child)
			node.Count += child.Count
		}

		sortShares(node.Children)
		root.Children = append(root.Children, node)
		root.Count += node.Count
	}

	sortShares(root.Children)

	return root
}

// SigningShare folds the capture into owner > signing id > binary.
func SigningShare(events []event.Event) Share {
	type key struct{ team, sign, name string }
	counts := map[key]int{}
	platform := map[string]bool{}

	for _, e := range events {
		var team, sign, name string
		var sys bool

		if e.Target.Known() {
			team, sign, sys = e.Target.Team, e.Target.Sign, e.Target.Sys
		} else {
			team, sign, sys = e.Team, e.Sign, e.Sys
		}

		name = classify.Command(e.Image())
		if name == "" {
			continue
		}

		owner := team
		switch {
		case sys:
			owner = "Apple"
		case team == "":
			owner = "no team"
		}

		k := key{team: owner, sign: sign, name: name}
		counts[k]++
		if sys {
			platform[owner] = true
		}
	}

	byTeam := map[string]map[string]map[string]int{}
	for k, n := range counts {
		if byTeam[k.team] == nil {
			byTeam[k.team] = map[string]map[string]int{}
		}

		if byTeam[k.team][k.sign] == nil {
			byTeam[k.team][k.sign] = map[string]int{}
		}

		byTeam[k.team][k.sign][k.name] += n
	}

	root := Share{Name: "everything"}
	for team, signs := range byTeam {
		node := Share{Name: team, Tone: toneOf(team, platform[team])}
		for sign, names := range signs {
			child := Share{Name: sign, Tone: node.Tone}
			if sign == "" {
				child.Name = "unsigned"
				child.Tone = "unsigned"
			}

			for name, n := range names {
				child.Children = append(child.Children, Share{
					Name:  name,
					Count: n,
					Tone:  child.Tone,
				})
				child.Count += n
			}

			sortShares(child.Children)
			node.Children = append(node.Children, child)
			node.Count += child.Count
		}

		sortShares(node.Children)
		root.Children = append(root.Children, node)
		root.Count += node.Count
	}

	sortShares(root.Children)

	return root
}

// toneOf says whose a binary is: Apple, a vendor, or nobody.
func toneOf(team string, platform bool) string {
	switch {
	case platform:
		return "apple"
	case team == "no team":
		return "adhoc"
	default:
		return "third"
	}
}

func sortShares(list []Share) {
	sort.Slice(list, func(i, j int) bool {
		if list[i].Count != list[j].Count {
			return list[i].Count > list[j].Count
		}

		return list[i].Name < list[j].Name
	})
}
