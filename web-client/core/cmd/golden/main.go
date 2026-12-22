package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"dnf-web-core/sim"
)

type GoldenFrame struct {
	Input    uint32       `json:"input"`
	Snapshot sim.Snapshot `json:"snapshot"`
}

func runScenario(data *sim.CoreData, name string, frames int, fn func(f int) uint32, outDir string) error {
	w := sim.NewWorld(data)
	outPath := filepath.Join(outDir, name+".jsonl")
	fp, err := os.Create(outPath)
	if err != nil {
		return err
	}
	defer fp.Close()
	enc := json.NewEncoder(fp)
	for f := 1; f <= frames; f++ {
		inp := fn(f)
		snap := w.Step(inp)
		if err := enc.Encode(GoldenFrame{Input: inp, Snapshot: snap}); err != nil {
			return err
		}
	}
	fmt.Printf("Generated %s (%d frames)\n", outPath, frames)
	return nil
}

func main() {
	corePath := filepath.Join("..", "..", "public", "assets", "packs", "core.json")
	outDir := filepath.Join("..", "..", "tests", "golden")
	if len(os.Args) >= 3 {
		corePath = os.Args[1]
		outDir = os.Args[2]
	}
	raw, err := os.ReadFile(corePath)
	if err != nil {
		panic(err)
	}
	data, err := sim.ParseCoreData(raw)
	if err != nil {
		panic(err)
	}
	if err := os.MkdirAll(outDir, 0755); err != nil {
		panic(err)
	}

	// 1. Idle -> Walk right -> double-tap Dash right -> stop -> turn left -> walk left
	if err := runScenario(data, "01_move_dash_turn", 240, func(f int) uint32 {
		switch {
		case f <= 20:
			return 0
		case f <= 60:
			return sim.InputRight
		case f == 61, f == 62:
			return 0
		case f == 63, f == 64:
			return sim.InputRight
		case f == 65, f == 66:
			return 0
		case f >= 67 && f <= 130:
			return sim.InputRight
		case f <= 165:
			return 0
		case f <= 225:
			return sim.InputLeft
		default:
			return 0
		}
	}, outDir); err != nil {
		panic(err)
	}

	// 2. Jump takeoff -> air drift right -> apex -> landing -> left jump
	if err := runScenario(data, "02_jump_air", 180, func(f int) uint32 {
		var m uint32
		if f == 15 || f == 105 {
			m |= sim.InputJump
		}
		if f >= 15 && f <= 65 {
			m |= sim.InputRight
		}
		if f >= 105 && f <= 155 {
			m |= sim.InputLeft
		}
		return m
	}, outDir); err != nil {
		panic(err)
	}

	// 3. Combo input buffer & cancel window (attack1 -> buffered attack2 -> buffered attack3)
	if err := runScenario(data, "03_combo_buffer_cancel", 180, func(f int) uint32 {
		if f == 10 || f == 32 || f == 60 {
			return sim.InputAttack
		}
		return 0
	}, outDir); err != nil {
		panic(err)
	}

	// 4. Hit Goblin with full 3-hit combo: hitstop, hitstun, knockback, launch, bounce, knockdown, wakeup
	if err := runScenario(data, "04_hit_hitstop_juggle", 300, func(f int) uint32 {
		switch {
		case f == 5, f == 6:
			return sim.InputRight
		case f == 7, f == 8:
			return 0
		case f >= 9 && f <= 42:
			return sim.InputRight
		case f == 48 || f == 74 || f == 104:
			return sim.InputAttack
		default:
			return 0
		}
	}, outDir); err != nil {
		panic(err)
	}
}
