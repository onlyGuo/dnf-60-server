package sim

import "math"

// Input bitmask sampled once per 60Hz logic tick (never inside DOM event callbacks).
const (
	InputLeft   uint32 = 1 << 0
	InputRight  uint32 = 1 << 1
	InputUp     uint32 = 1 << 2
	InputDown   uint32 = 1 << 3
	InputJump   uint32 = 1 << 4 // C
	InputAttack uint32 = 1 << 5 // X
	InputSkill1 uint32 = 1 << 6 // Z (upper/skill placeholder)
	InputDash   uint32 = 1 << 7 // optional explicit dash hold
)

// Character state IDs (deterministic integers for differential testing).
const (
	StateIdle    = 0
	StateWalk    = 1
	StateDash    = 2
	StateJump    = 3
	StateAttack1 = 4
	StateAttack2 = 5
	StateAttack3 = 6
	StateHit     = 7
	StateDown    = 8
)

var stateNames = map[int]string{
	StateIdle:    "idle",
	StateWalk:    "walk",
	StateDash:    "dash",
	StateJump:    "jump",
	StateAttack1: "attack1",
	StateAttack2: "attack2",
	StateAttack3: "attack3",
	StateHit:     "hit",
	StateDown:    "down",
}

// World bounds matching a Hendon Myre / tutorial side-scrolling lane.
//
// 线 A（t12）起，速度/重力/受击/判定参数不再以 Go 常量写死在本文件：
// 统一由 PhysicsProfile（core/sim/profile.go；嵌入 profiles/ch12.profile.json + ch12.lineA.json，
// 与 TS 的 web-client/src/data/physicsProfile.ts 同源）驱动。t1/t2 实证出处：
//   Walk (0x5082BB..0x508315, flt_10D65B8..10D65C4, 0x50932F..0x50937E): X=143, X_slant=119, Y=114, Y_slant=95
//   Dash (0x7D0419..0x7D046C, flt_10D9C48..10D9C4C): X=286, X_slant=238, Y=136, Y_slant=114
//   Normal Jump Air Control (0x5095CF..0x50967B): X=143/119, Y=114>>1=57, Y_slant=95>>1=47
//   Dash Jump (0x509497..0x5094BB): X=286, Y=0
//   Standard Z gravity accel (0x6ED352, 0x6EE2C3, 0x6FA932): -1500 px/s^2
//   NOTE: Player takeoff vz (sub_1FB4D77) / getGravity (sub_1FCE845) live in .tvmp and are NOT
//         dynamically verified (t4 blocked): [jump power] 430 is a provisional profile default only.
//   Hit recovery (sub_5062F0 0x5062F0, t1 §5.2):
//     reaction 1 (damage) → 800 px/s, delay=trunc(s*333); reaction 2 (down) → 400 px/s, delay=trunc(s*333);
//     else → base 150 + interpolation min; v2[3]/v2[6]/v2[2]==-1 handled; accel = -1000*speed/delay.
//     PvE etcparameter.etc 2000/500/0/500 (t6 provenance); PvP values provisional.
const (
	WorldMinX = 60.0
	WorldMaxX = 1140.0
	WorldMinY = 300.0 // depth lane back (screen upper)
	WorldMaxY = 510.0 // depth lane front (screen lower)
)

// Deterministic LCG RNG (matching zero external state for exact replay).
type LCG uint32

func (r *LCG) NextInt(n int) int {
	*r = LCG(uint32(*r)*1664525 + 1013904223)
	if n <= 0 {
		return 0
	}
	return int((uint32(*r) >> 16) % uint32(n))
}

type Rect3D struct {
	X int `json:"x"`
	Y int `json:"y"`
	Z int `json:"z"`
	W int `json:"w"`
	H int `json:"h"`
	D int `json:"d"`
}

func (a Rect3D) Overlaps(b Rect3D) bool {
	return a.X < b.X+b.W && a.X+a.W > b.X &&
		a.Y < b.Y+b.H && a.Y+a.H > b.Y &&
		a.Z < b.Z+b.D && a.Z+a.D > b.Z
}

type Actor struct {
	X, Y, Z        float64
	VX, VY, VZ     float64
	Facing         int // +1 right, -1 left
	State          int
	SubState       int
	AnimName       string
	AnimFrame      int
	AnimElapsedMs  float64
	Hitstop        int // remaining freeze ticks
	Hitstun        int // remaining stagger ticks
	DownTicks      int
	Hp             int
	HpMax          int
	Combo          int
	ComboTimer     int
	AttackHitMask  bool // true if current swing already connected with target
	Grounded       bool
	InvulnTicks    int
	KnockbackAccel float64 // px/s^2 linear deceleration from 0x5064AF (-speed * 1000 / hitDelayMs)
	DashJump       bool    // true if jumped while dashing (0x509497: X=286, Y=0)
	BufferAttack   int     // input buffer ticks remaining
	BufferJump     int
	DashTapDir     int // -1 left, +1 right
	DashTapWindow  int
	LastMoveDir    int
	PrevInput      uint32
	WakeupDuration int
}

type Event struct {
	Kind   string  `json:"kind"` // "sfx", "hit", "fx"
	Name   string  `json:"name"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Z      float64 `json:"z"`
	Damage int     `json:"damage,omitempty"`
}

type ActorSnapshot struct {
	X         int     `json:"x"` // fixed milli-px? keep float rounded to 3 decimals via r3
	XF        float64 `json:"xf"`
	YF        float64 `json:"yf"`
	ZF        float64 `json:"zf"`
	VX        float64 `json:"vx"`
	VY        float64 `json:"vy"`
	VZ        float64 `json:"vz"`
	Facing    int     `json:"facing"`
	StateID   int     `json:"state_id"`
	State     string  `json:"state"`
	SubState  int     `json:"sub_state"`
	Anim      string  `json:"anim"`
	AnimFrame int     `json:"anim_frame"`
	SpriteIdx int     `json:"sprite_idx"`
	PosX      int     `json:"pos_x"`
	PosY      int     `json:"pos_y"`
	Hitstop   int     `json:"hitstop"`
	Hitstun   int     `json:"hitstun"`
	Hp        int     `json:"hp"`
	Combo     int     `json:"combo"`
	Hitbox    *Rect3D `json:"active_hitbox,omitempty"`
	Hurtbox   Rect3D  `json:"hurtbox"`
}

type Snapshot struct {
	Frame  int           `json:"frame"`
	Player ActorSnapshot `json:"player"`
	Goblin ActorSnapshot `json:"goblin"`
	Events []Event       `json:"events,omitempty"`
}

type World struct {
	Data   *CoreData
	// Profile 为线 A 版本化物理/受击 profile（默认嵌入 ch12；可由 NewWorldWithProfile / wasm init 注入覆盖）。
	Profile *PhysicsProfile
	TickHz  float64
	TickMs  float64
	Frame  int
	RNG    LCG
	Player Actor
	Goblin Actor
	Events []Event

	// Warnings 运行期去重告警（hit.Warnings、hurtBox 回退等）；由 wasm warnings() 导出供测试/启动输出。
	Warnings []string
	warnSeen map[string]bool

	// jumpVelZ 为起跳初速 px/s（provisional：[jump power] 430 或 lineA fallback；t4 动态校准前非原版实测）。
	jumpVelZ float64
}

func NewWorld(data *CoreData) *World {
	prof, err := LoadEmbeddedCh12Profile()
	if err != nil {
		panic("ch12 physics profile 加载失败: " + err.Error())
	}
	return NewWorldWithProfile(data, prof)
}

// NewWorldWithProfile 以指定 profile 构造 World（供 t24 ch5 覆盖或测试注入；不得用 A12 profile 顶替 ch5）。
func NewWorldWithProfile(data *CoreData, prof *PhysicsProfile) *World {
	if prof == nil {
		panic("NewWorldWithProfile: nil profile")
	}
	w := &World{Data: data, Profile: prof, Warnings: []string{}, warnSeen: map[string]bool{}}
	if prof.TickHz > 0 {
		w.TickHz = prof.TickHz
	} else {
		w.TickHz = 60
	}
	w.TickMs = 1000.0 / w.TickHz
	// 起跳初速：profile.physics.jumpVzFromPvf=true 时取 PVF [jump power]（.tvmp sub_1FB4D77 静态不可读；
	// 430 为 provisional/待 t4 动态校准，不是原版实测）；缺失时用 profile lineA 的显式 fallback。
	jp := w.Data.Swordman.Physics.JumpPower
	if !prof.Physics.JumpVzFromPvf || jp <= 0 {
		jp = prof.LineA.JumpVzFallback
	}
	w.jumpVelZ = jp
	w.Reset()
	return w
}

// warnOnce 记录一次去重告警（同一消息只保留一次）。
func (w *World) warnOnce(msg string) {
	if msg == "" || w.warnSeen == nil {
		return
	}
	if w.warnSeen[msg] {
		return
	}
	w.warnSeen[msg] = true
	w.Warnings = append(w.Warnings, msg)
}


func (w *World) Reset() {
	w.Frame = 0
	w.RNG = LCG(0x1337A120)
	// 线 A（t46/R2-A6）：Warnings 是 per-world 运行期诊断，Reset 必须一并清空（含 warnSeen 去重表），
	// 否则上一局/上一段重放累积的告警会泄漏到新一局，warnSeen 还会抑制新一局应有的去重告警。
	w.Warnings = []string{}
	w.warnSeen = map[string]bool{}
	hp := int(w.Data.Swordman.Physics.HpMax)
	if hp <= 0 {
		hp = 180
	}
	w.Player = Actor{
		X: 280, Y: 410, Z: 0,
		Facing:   1,
		State:    StateIdle,
		AnimName: "stay",
		Hp:       hp,
		HpMax:    hp,
		Grounded: true,
	}
	ghp := w.Data.Goblin.HpMax
	if ghp <= 0 {
		ghp = 1200
	}
	w.Goblin = Actor{
		X: 520, Y: 410, Z: 0,
		Facing:   -1,
		State:    StateIdle,
		AnimName: "stay",
		Hp:       ghp,
		HpMax:    ghp,
		Grounded: true,
	}
	w.Events = nil
}

func r3(v float64) float64 {
	return math.Round(v*1000.0) / 1000.0
}

func (w *World) animFor(isPlayer bool, name string) *AniData {
	var m map[string]AniData
	if isPlayer {
		m = w.Data.Swordman.Animations
	} else {
		m = w.Data.Goblin.Animations
	}
	if a, ok := m[name]; ok {
		return &a
	}
	return nil
}

func setState(a *Actor, st int, anim string) {
	a.State = st
	a.SubState = 0
	a.AnimName = anim
	a.AnimFrame = 0
	a.AnimElapsedMs = 0
	if st == StateAttack1 || st == StateAttack2 || st == StateAttack3 {
		a.AttackHitMask = false
	}
}

func (w *World) activeAttackBox(a *Actor, isPlayer bool) *Rect3D {
	ani := w.animFor(isPlayer, a.AnimName)
	if ani == nil || a.AnimFrame < 0 || a.AnimFrame >= len(ani.Frames) {
		return nil
	}
	f := ani.Frames[a.AnimFrame]
	var bx Box3D
	if len(f.AttackBoxes) > 0 {
		bx = f.AttackBoxes[0]
	} else if isPlayer && (a.State == StateAttack1 || a.State == StateAttack2) && a.AnimFrame >= 2 && a.AnimFrame <= 5 {
		// 剑士 attack1/2 的 .ani 无 0x0F 攻击框（t2 §4）：来源未定位（可能由武器判定/引擎默认盒生成），
		// 用 profile lineA.hitboxes 的可配置 fallback 表（provisional）；attack3 帧 2/3 用 .ani 真实 0x0F 框。
		if a.State == StateAttack1 {
			bx = w.Profile.LineA.PlayerAttack1Box
		} else {
			bx = w.Profile.LineA.PlayerAttack2Box
		}
	} else {
		return nil
	}
	worldX := int(math.Round(a.X)) + bx.X
	if a.Facing < 0 {
		worldX = int(math.Round(a.X)) - (bx.X + bx.W)
	}
	r := Rect3D{
		X: worldX,
		Y: int(math.Round(a.Y)) + bx.Y,
		Z: int(math.Round(a.Z)) + bx.Z,
		W: bx.W,
		H: bx.H,
		D: bx.D,
	}
	return &r
}

func (w *World) hurtBox(a *Actor, isPlayer bool) Rect3D {
	hb := w.Profile.LineA
	halfW, halfH, height := hb.PlayerHurtHalfW, hb.PlayerHurtHalfH, hb.PlayerHurtHeight
	if !isPlayer {
		// 非玩家：读 .mob 数据的 Width/Depth，与 TS mobHurtBox 同式：
		// halfW = max(profile.mobHurtHalfW, round(width/2))。缺省（<=0）回退 profile 并去重告警。
		// Depth 本轮仅校验/告警：TS 的 PvfMonsterDef 尚无 depth（pvfCatalog 不在线 A 范围），深度维度
		// 仍用 profile mobHurtHalfH；.mob depth/floatingHeight 接入框归 t20（文档已注明降级）。
		width := w.Data.Goblin.Width
		if width <= 0 {
			w.warnOnce("mob width 缺失：hurtBox halfW 回退 profile mobHurtHalfW")
			width = hb.MobHurtHalfW * 2
		}
		if w.Data.Goblin.Depth <= 0 {
			w.warnOnce("mob depth 缺失：hurtBox 深度维度回退 profile mobHurtHalfH（depth 接入归 t20）")
		}
		halfW = hb.MobHurtHalfW
		if r := int(math.Round(float64(width) / 2)); r > halfW {
			halfW = r
		}
		halfH, height = hb.MobHurtHalfH, hb.MobHurtHeightDefault
	}
	if a.State == StateDown {
		height = hb.MobHurtHeightDown
	}
	return Rect3D{
		X: int(math.Round(a.X)) - halfW,
		Y: int(math.Round(a.Y)) - halfH,
		Z: int(math.Round(a.Z)),
		W: halfW * 2,
		H: halfH * 2,
		D: height,
	}
}

// Step advances the simulation by exactly 1 fixed logic tick (1/60 s = 16.6667 ms).
func (w *World) Step(input uint32) Snapshot {
	w.Frame++
	w.Events = w.Events[:0]

	p := &w.Player
	g := &w.Goblin

	pressed := input &^ p.PrevInput
	p.PrevInput = input

	// Input buffers (6 ticks = 100ms window for crisp DNF combo canceling)
	if pressed&InputAttack != 0 {
		p.BufferAttack = 6
	} else if p.BufferAttack > 0 {
		p.BufferAttack--
	}
	if pressed&InputJump != 0 {
		p.BufferJump = 6
	} else if p.BufferJump > 0 {
		p.BufferJump--
	}
	if p.ComboTimer > 0 {
		p.ComboTimer--
		if p.ComboTimer == 0 {
			p.Combo = 0
		}
	}

	// Double-tap dash detection (classic DNF feel)
	if p.DashTapWindow > 0 {
		p.DashTapWindow--
	}
	moveDir := 0
	if input&InputLeft != 0 {
		moveDir = -1
	} else if input&InputRight != 0 {
		moveDir = 1
	}
	tapRight := pressed&InputRight != 0
	tapLeft := pressed&InputLeft != 0
	if tapRight || tapLeft {
		td := 1
		if tapLeft {
			td = -1
		}
		if p.DashTapDir == td && p.DashTapWindow > 0 {
			p.SubState = 1 // armed dash!
			p.DashTapWindow = 0
		} else {
			p.DashTapDir = td
			p.DashTapWindow = 16
		}
	}
	_ = moveDir

	// Step player (honoring hitstop freeze ticks!)
	if p.Hitstop > 0 {
		p.Hitstop--
	} else {
		w.stepPlayer(input, pressed)
	}

	// Step goblin (honoring hitstop freeze ticks!)
	if g.Hitstop > 0 {
		g.Hitstop--
	} else {
		w.stepGoblin()
	}

	// Check Player -> Goblin hitbox vs hurtbox collision
	// 起身无敌窗（InvulnTicks>0，t1 §5.4/BOUNCE-02）：命中检测直接短路，保持可出招但不造成伤害/状态变化；
	// 不置 AttackHitMask（否则窗后攻击会因已"命中过"而无法再命中）。
	if p.State == StateAttack1 || p.State == StateAttack2 || p.State == StateAttack3 {
		if !p.AttackHitMask && g.InvulnTicks <= 0 {
			if atkBox := w.activeAttackBox(p, true); atkBox != nil {
				hurt := w.hurtBox(g, false)
				if atkBox.Overlaps(hurt) {
					w.applyPlayerHit(p, g)
				}
			}
		}
	}

	// Clamp entities inside world lane（goblin 越界时按 X 轴水平反弹 trunc(vx×-0.2)；玩家保持清零）
	clampWorld(p)
	w.clampGoblinWorld(g)

	return w.Snapshot()
}

func (w *World) applyPlayerHit(p, g *Actor) {
	prof := w.Profile
	// 防御性早退：调用方已守卫 InvulnTicks，这里再保证无敌目标零状态变化（HP/Combo/Hitstop/击退都不变）。
	if g.InvulnTicks > 0 {
		return
	}
	p.AttackHitMask = true
	atkKey := "attack1"
	hitSfx := "kata_hit_01.wav"
	baseDmg := 95
	if p.State == StateAttack2 {
		atkKey = "attack2"
		hitSfx = "kata_hit_02.wav"
		baseDmg = 115
	} else if p.State == StateAttack3 {
		atkKey = "attack3"
		hitSfx = "kata_hit_02.wav"
		baseDmg = 165
	}
	info := w.Data.Swordman.Attacks[atkKey]
	dmg := baseDmg + info.DamageBonus + w.RNG.NextInt(15)
	g.Hp -= dmg
	if g.Hp <= 0 {
		g.Hp = g.HpMax // training dummy auto-respawns HP so continuous testing never stalls
	}
	p.Combo++
	p.ComboTimer = 150
	// hitstop 独立顿帧：静态未定位（t1 §8.1）；profile 默认 0=不启用；非 0 时为 provisional 可配置值（单测覆盖）。
	hitstop := prof.LineA.HitstopTicks
	p.Hitstop = hitstop
	g.Hitstop = hitstop

	// 击退/硬直/减速：sub_5062F0（0x5062F0，t1 §5.2）完整分支；reaction 取 [damage reaction]（t2 §2.2）。
	// A12 全量 .atk 无 hit stop 标签：v2[4] 暂用 profile hitStopRaw（provisional 60，待 t4 动态校准）。
	g.Facing = -p.Facing
	g.VY = 0
	hit := ComputeHitReaction(prof, HitParamsInput{
		ReactionClass: ReactionClass(info.Reaction),
		HitStopRaw:    prof.LineA.HitStopRawValue,
		HitRecovery:   w.Data.Goblin.HitRecovery,
		Mode:          "pve",
	})
	for _, msg := range hit.Warnings {
		w.warnOnce(msg)
	}
	if hit.DelayMs > 0 {
		g.Hitstun = int(math.Ceil(float64(hit.DelayMs) / w.TickMs))
	}
	// decay 开关（CSafeInt(this+0x2494)）：开 → 速度=初速、accel=-1000*speed/delay；关 → 速度/加速度归零。
	// accel 随朝向取反：Facing=+1 → 负（减速到 0）；朝左 → 正，保证 |VX| 线性减到 0。
	g.VX = float64(p.Facing) * hit.Speed
	g.KnockbackAccel = float64(p.Facing) * hit.Accel

	if info.LiftUp > 0 && (info.Reaction == "down" || !g.Grounded) {
		// 浮空初速 vz = [lift up] × profile scale（provisional：.tvmp sub_1FB4D77 静态不可读，旧 1.58 系数作废）。
		g.VZ = info.LiftUp * prof.LineA.LiftUpVzScale
		g.Grounded = false
		setState(g, StateHit, "damage1")
	} else if info.Reaction == "down" {
		// reaction=down 但 .atk [lift up]=0：无起跳初速证据（旧 Go 的 300 无出处，已移除）→ 直接倒地。
		// DownTicks 取 profile lineA.downTicks（provisional/旧值 42，待 t4）。
		g.VZ = 0
		g.Grounded = true
		g.DownTicks = prof.LineA.DownTicks
		setState(g, StateDown, "down")
	} else {
		setState(g, StateHit, "damage1")
	}

	w.Events = append(w.Events, Event{Kind: "sfx", Name: hitSfx, X: g.X, Y: g.Y, Z: g.Z})
	w.Events = append(w.Events, Event{Kind: "hit", Name: atkKey, X: g.X, Y: g.Y, Z: g.Z + 40, Damage: dmg})
}

func (w *World) stepPlayer(input, pressed uint32) {
	p := &w.Player
	prof := w.Profile
	dt := w.TickMs / 1000.0
	dx := 0.0
	dy := 0.0
	if input&InputLeft != 0 {
		dx -= 1
	}
	if input&InputRight != 0 {
		dx += 1
	}
	if input&InputUp != 0 {
		dy -= 1
	}
	if input&InputDown != 0 {
		dy += 1
	}

	wantDash := (input&InputDash != 0) || (p.SubState == 1 && dx != 0)
	if dx == 0 {
		p.SubState = 0
	}

	switch p.State {
	case StateIdle, StateWalk, StateDash:
		if p.BufferAttack > 0 {
			p.BufferAttack = 0
			w.startAttack(p, StateAttack1, "attack1", "sm_atk_01.wav", "kata_01.wav")
			p.VX = 0
			p.VY = 0
			break
		}
		if p.BufferJump > 0 && p.Grounded {
			p.BufferJump = 0
			p.Grounded = false
			p.DashJump = (p.State == StateDash)
			p.VZ = w.jumpVelZ
			if dx != 0 {
				p.Facing = sign(dx)
			}
			setState(p, StateJump, "jump")
			w.Events = append(w.Events, Event{Kind: "sfx", Name: "sm_jump.wav", X: p.X, Y: p.Y, Z: p.Z})
			break
		}
		if dx != 0 || dy != 0 {
			if dx != 0 {
				p.Facing = sign(dx)
			}
			// 两段缩放：层 A getMoveSpeedRate(axis)（25 槽，默认空 → 1.0，不 clamp）；层 B 属性千分比 s=attr*0.001。
			// World 无 25 槽数据（t1 §11#5 未追）→ 传 nil；attr 未提供 → 0 → 1.0（未收属性包不启用倍率）。
			attrScale := MoveAttrScale(0, prof.Movement.SpeedRateScale)
			rate0 := GetMoveSpeedRate(nil, 0)
			rate1 := GetMoveSpeedRate(nil, 1)
			if wantDash || (p.State == StateDash && dx != 0) {
				p.VX, p.VY = ComputeMoveVelocity(prof, int(dx), int(dy), "dash", rate0, rate1, attrScale)
				if p.State != StateDash {
					setState(p, StateDash, "dash")
				}
			} else {
				p.VX, p.VY = ComputeMoveVelocity(prof, int(dx), int(dy), "walk", rate0, rate1, attrScale)
				if p.State != StateWalk {
					setState(p, StateWalk, "move")
				}
			}
		} else {
			// Crisp stop
			p.VX = 0
			p.VY = 0
			if p.State != StateIdle {
				setState(p, StateIdle, "stay")
			}
		}

	case StateJump:
		// PC 空中控制（t1 §3）：冲刺跳 X=286/Y=0；普通跳 X=行走表（不折半）、Y=行走表>>1（57/47）。
		attrScale := MoveAttrScale(0, prof.Movement.SpeedRateScale)
		rate0 := GetMoveSpeedRate(nil, 0)
		rate1 := GetMoveSpeedRate(nil, 1)
		if p.DashJump {
			p.VX, p.VY = ComputeMoveVelocity(prof, int(dx), 0, "dashJump", rate0, rate1, attrScale)
		} else {
			p.VX, p.VY = ComputeMoveVelocity(prof, int(dx), int(dy), "air", rate0, rate1, attrScale)
		}
		if dx != 0 {
			p.Facing = sign(dx)
		}
		// 半隐式 Euler：vz -= g*dt; z += vz*dt（积分次序待确认，t1 §11#3；重力 g 为静态实证 1500）。
		p.VZ -= prof.Physics.Gravity * dt
		p.Z += p.VZ * dt
		if p.Z <= 0 {
			p.Z = 0
			p.VZ = 0
			p.Grounded = true
			p.DashJump = false
			if dx != 0 || dy != 0 {
				setState(p, StateWalk, "move")
			} else {
				setState(p, StateIdle, "stay")
			}
		} else {
			// Map jump.ani frames: ascending (0..7), descending (8..14)
			if p.VZ >= 0 && p.AnimFrame > 7 {
				p.AnimFrame = 3
			} else if p.VZ < 0 && p.AnimFrame < 8 {
				p.AnimFrame = 8
			}
		}

	case StateAttack1, StateAttack2, StateAttack3:
		// Small forward step on sword swing
		if p.AnimFrame == 1 || p.AnimFrame == 2 {
			p.VX = float64(p.Facing) * 42
		} else {
			p.VX *= 0.65
		}
		p.VY = 0
		ani := w.animFor(true, p.AnimName)
		cancelFrame := 6
		if ani != nil && len(ani.Frames) > 4 {
			cancelFrame = len(ani.Frames) - 4
		}
		// Cancel window: attack1 -> attack2 -> attack3
		if p.BufferAttack > 0 && p.AnimFrame >= cancelFrame {
			if p.State == StateAttack1 {
				p.BufferAttack = 0
				w.startAttack(p, StateAttack2, "attack2", "sm_atk_02.wav", "kata_02.wav")
				break
			} else if p.State == StateAttack2 {
				p.BufferAttack = 0
				w.startAttack(p, StateAttack3, "attack3", "sm_atk_03.wav", "kata_03.wav")
				break
			}
		}
	}

	p.X += p.VX * dt
	p.Y += p.VY * dt

	// Advance animation strictly by PVF .ani frame delays!
	w.advanceAnim(p, true, func() {
		if p.State == StateAttack1 || p.State == StateAttack2 || p.State == StateAttack3 {
			setState(p, StateIdle, "stay")
		}
	})
}

func (w *World) startAttack(p *Actor, st int, anim, voiceSfx, weapSfx string) {
	setState(p, st, anim)
	w.Events = append(w.Events, Event{Kind: "sfx", Name: voiceSfx, X: p.X, Y: p.Y, Z: p.Z})
	w.Events = append(w.Events, Event{Kind: "sfx", Name: weapSfx, X: p.X, Y: p.Y, Z: p.Z})
}

func (w *World) stepGoblin() {
	g := &w.Goblin
	prof := w.Profile
	dt := w.TickMs / 1000.0
	if g.InvulnTicks > 0 {
		g.InvulnTicks--
	}
	switch g.State {
	case StateHit:
		g.X += g.VX * dt
		// Linear knockback deceleration matching DNF.exe 0x5064AF (accel = -speed*1000/hitDelayMs)
		if g.KnockbackAccel != 0 && g.Grounded {
			prevSign := g.VX >= 0
			g.VX += g.KnockbackAccel * dt
			if (g.VX >= 0) != prevSign {
				g.VX = 0
				g.KnockbackAccel = 0
			}
		} else {
			g.VX *= prof.LineA.HitGroundFriction
		}
		if !g.Grounded || g.VZ != 0 {
			g.VZ -= prof.Physics.Gravity * dt
			g.Z += g.VZ * dt
			if g.Z <= 0 {
				g.Z = 0
				// 水平反弹（0x5075B8，t1 §7）：X 轴 vx = trunc(vx × -0.2)；触发条件静态未完全定位 → provisional（落地）。
				if prof.LineA.HorizBounceLand {
					g.VX = BounceHorizontal(g.VX, prof.Hit.BounceFactor)
					g.KnockbackAccel = 0
				}
				if prof.LineA.GroundBounceOn && g.VZ < prof.LineA.GroundBounceThresh {
					// Z 轴落地弹跳无 PC 证据：默认禁用；仅在 profile 显式开启时启用（provisional）。
					g.VZ = -g.VZ * prof.LineA.GroundBounceFactor
					g.VX *= 0.65
					setState(g, StateDown, "down")
					g.DownTicks = prof.LineA.DownTicks + 6
				} else {
					g.VZ = 0
					g.Grounded = true
					setState(g, StateDown, "down")
					g.DownTicks = prof.LineA.DownTicks
				}
			}
		} else {
			g.Hitstun--
			if g.Hitstun <= 0 {
				g.VX = 0
				g.KnockbackAccel = 0
				setState(g, StateIdle, "stay")
			}
		}
	case StateDown:
		g.X += g.VX * dt
		g.VX *= prof.LineA.DownFriction
		if !g.Grounded || g.VZ != 0 {
			g.VZ -= prof.Physics.Gravity * dt
			g.Z += g.VZ * dt
			if g.Z <= 0 {
				g.Z = 0
				g.VZ = 0
				g.Grounded = true
			}
		} else {
			g.DownTicks--
			if g.DownTicks <= 0 {
				g.VX = 0
				g.KnockbackAccel = 0
				// 起身无敌：profile engine.hit.standUpInvincibleMs（PvE 500ms → 30 tick；PvP 值 provisional）。
				g.InvulnTicks = StandUpInvincibleTicks(prof, "pve")
				setState(g, StateIdle, "stay")
			}
		}
	default:
		// Idle breathing dummy facing player
		if w.Player.X < g.X {
			g.Facing = -1
		} else {
			g.Facing = 1
		}
	}
	w.advanceAnim(g, false, nil)
}

func (w *World) advanceAnim(a *Actor, isPlayer bool, onFinish func()) {
	ani := w.animFor(isPlayer, a.AnimName)
	if ani == nil || len(ani.Frames) == 0 {
		return
	}
	a.AnimElapsedMs += w.TickMs
	for {
		delay := float64(ani.Frames[a.AnimFrame].DelayMs)
		if delay <= 0 {
			delay = 100
		}
		if a.AnimElapsedMs < delay {
			break
		}
		a.AnimElapsedMs -= delay
		if a.AnimFrame+1 < len(ani.Frames) {
			a.AnimFrame++
		} else if ani.Loop {
			a.AnimFrame = 0
		} else {
			if onFinish != nil {
				onFinish()
			}
			break
		}
	}
}

func clampWorld(a *Actor) {
	if a.X < WorldMinX {
		a.X = WorldMinX
		a.VX = 0
	} else if a.X > WorldMaxX {
		a.X = WorldMaxX
		a.VX = 0
	}
	if a.Y < WorldMinY {
		a.Y = WorldMinY
		a.VY = 0
	} else if a.Y > WorldMaxY {
		a.Y = WorldMaxY
		a.VY = 0
	}
}

// clampGoblinWorld 钳制 goblin 到世界范围；X 越界时按 PC 水平反弹（t1 §7：vx = trunc(vx × bounceFactor)）
// 实现——0x5075B8 是 X 轴速度翻转，因此撞墙后反向滑动（减速仍由 KnockbackAccel 继续）。
// 触发条件（phys+0xDC==4、this+0x22F0 标记）静态未完全定位 → provisional。
func (w *World) clampGoblinWorld(g *Actor) {
	if g.X < WorldMinX {
		g.X = WorldMinX
		if g.VX < 0 {
			g.VX = BounceHorizontal(g.VX, w.Profile.Hit.BounceFactor)
			g.KnockbackAccel = -g.KnockbackAccel
		}
	} else if g.X > WorldMaxX {
		g.X = WorldMaxX
		if g.VX > 0 {
			g.VX = BounceHorizontal(g.VX, w.Profile.Hit.BounceFactor)
			g.KnockbackAccel = -g.KnockbackAccel
		}
	}
	if g.Y < WorldMinY {
		g.Y = WorldMinY
		g.VY = 0
	} else if g.Y > WorldMaxY {
		g.Y = WorldMaxY
		g.VY = 0
	}
}

func sign(v float64) int {
	if v < 0 {
		return -1
	}
	return 1
}

func (w *World) snapActor(a *Actor, isPlayer bool) ActorSnapshot {
	sprIdx := 0
	posX, posY := 0, 0
	ani := w.animFor(isPlayer, a.AnimName)
	if ani != nil && a.AnimFrame >= 0 && a.AnimFrame < len(ani.Frames) {
		f := ani.Frames[a.AnimFrame]
		sprIdx = f.SpriteIndex
		posX = f.PosX
		posY = f.PosY
	}
	return ActorSnapshot{
		X:         int(math.Round(a.X * 1000)),
		XF:        r3(a.X),
		YF:        r3(a.Y),
		ZF:        r3(a.Z),
		VX:        r3(a.VX),
		VY:        r3(a.VY),
		VZ:        r3(a.VZ),
		Facing:    a.Facing,
		StateID:   a.State,
		State:     stateNames[a.State],
		SubState:  a.SubState,
		Anim:      a.AnimName,
		AnimFrame: a.AnimFrame,
		SpriteIdx: sprIdx,
		PosX:      posX,
		PosY:      posY,
		Hitstop:   a.Hitstop,
		Hitstun:   a.Hitstun,
		Hp:        a.Hp,
		Combo:     a.Combo,
		Hitbox:    w.activeAttackBox(a, isPlayer),
		Hurtbox:   w.hurtBox(a, isPlayer),
	}
}

func (w *World) Snapshot() Snapshot {
	ev := make([]Event, len(w.Events))
	copy(ev, w.Events)
	return Snapshot{
		Frame:  w.Frame,
		Player: w.snapActor(&w.Player, true),
		Goblin: w.snapActor(&w.Goblin, false),
		Events: ev,
	}
}
