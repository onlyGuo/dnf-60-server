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
	if err := os.MkdirAll(filepath.Dir(outPath), 0755); err != nil {
		return err
	}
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

	// 4. Hit Goblin with full 3-hit combo: hitstop, hitstun, knockback, launch, horizontal bounce, knockdown, wakeup.
	// 重录（t12 授权，2027-01-01）：按 PC 实证受击公式（sub_5062F0：reaction damage→800 px/s、down→400 px/s，
	// delay=trunc(s*333)=199ms；s 取 profile hitStopRaw=60 为 provisional/待 t4 校准）后，前两击（800 px/s 线性减速）
	// 会把石像推离 attack1/2 的 fallback 框并越过 attack3 的 .ani 帧框，因此重排输入时序：每次命中后走到目标身前再出下一击。
	// 旧时序（f48/f74/f104 原地三连）在新物理下第三击落空，不再作为对照标准；旧 golden 与差异见 docs/impl/line-a-physics.md。
	// 仍只用 0 / InputRight / InputAttack 掩码，共 300 帧；覆盖 attack1/2/3、reaction damage/down、浮空、水平反弹、倒地与起身无敌。
	if err := runScenario(data, "04_hit_hitstop_juggle", 300, func(f int) uint32 {
		switch {
		case f == 5, f == 6:
			return sim.InputRight
		case f == 7, f == 8:
			return 0
		case f >= 9 && f <= 42:
			return sim.InputRight
		// f43 松开以结束 dash（f9..f42 dash 到 446.8），f44..f72 按住 Right 为 new tap → walk（143 px/s）
		// 29 tick × 143/60 ≈ 69.1px → f73 时约 515.9（attack1 的 16..128 框覆盖石像 hurtbox 498..542）。
		case f == 43:
			return 0
		case f >= 44 && f <= 72:
			return sim.InputRight
		// attack1（[damage reaction] [damage]）：f79 命中 → 石像 520 → ~606.3（800 px/s 线性减速，约 86px）
		case f == 74:
			return sim.InputAttack
		// attack1 取消窗口（af≥6）内按攻击 → attack2（石像 606.3：玩家 ~523，框 539..651 覆盖 hurtbox 584..628）
		case f == 92:
			return sim.InputAttack
		// attack2 取消窗口（af≥7）内按攻击 → attack3（.ani 帧 2/3 的 0x0F 框；[damage reaction] [down]、[lift up] 300）
		case f == 112:
			return sim.InputAttack
		default:
			return 0
		}
	}, outDir); err != nil {
		panic(err)
	}

	// 5. 起身无敌窗（t41/R1-A1）：重放 04 到 118 帧（attack3 命中 → 击退/浮空/倒地），119..182 走近，183 起身进入
	//    30 tick 无敌窗（standUpInvincibleMs.pve=500ms / tickMs）。184 出 attack1：攻击框覆盖石像 hurtbox 但处于无敌窗内
	//    → 不命中（不造成伤害/状态变化，也不吞后续命中）。窗后 215 帧再按攻击（attack1 取消窗 → attack2），220 帧命中。
	//    Go Step 的命中判定由 `g.InvulnTicks<=0` 守卫（applyPlayerHit 另有防御性早退）。
	//    放 tests/golden/line-a/ 子目录：顶层 4 文件/900 帧的既有基线断言不变；本文件由 wasm-crosscheck 与
	//    baseline 的 t41 断言（golden-fixtures.test.mjs）覆盖。
	if err := runScenario(data, "line-a/05_wakeup_invuln", 240, func(f int) uint32 {
		switch {
		case f == 5, f == 6:
			return sim.InputRight
		case f == 7, f == 8:
			return 0
		case f >= 9 && f <= 42:
			return sim.InputRight
		case f == 43:
			return 0
		case f >= 44 && f <= 72:
			return sim.InputRight
		case f == 74, f == 92, f == 112:
			return sim.InputAttack
		case f >= 119 && f <= 182:
			return sim.InputRight
		case f == 184:
			// 窗内：此时石像 183 帧起身、InvulnTicks=30；attack1 攻击框覆盖却不得命中。
			return sim.InputAttack
		case f == 215:
			// 窗后：再按攻击（取消到 attack2），命中掉血。
			return sim.InputAttack
		default:
			return 0
		}
	}, outDir); err != nil {
		panic(err)
	}
}
