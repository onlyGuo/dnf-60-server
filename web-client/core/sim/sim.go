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
// Physics constants verified directly from unpacked D:\DNF\国服\A12\DNF.exe
// and Script.pvf etc/etcparameter.etc (lines 54-57):
//   Walk (0x5082BB..0x508315, flt_10D65B8..10D65C4, 0x50932F..0x50937E):
//     X=143 (0x8F), X_slant=119 (0x77), Y=114 (0x72), Y_slant=95 (0x5F)
//   Dash (0x7D0419..0x7D046C, 0x7D076D..0x7D07B8, flt_10D9C48..10D9C4C):
//     X=286 (0x11E), X_slant=238 (0xEE), Y=136 (0x88), Y_slant=114 (0x72)
//   Normal Jump Air Control (0x5095CF..0x50967B):
//     X=143, X_slant=119, Y=114>>1 (57), Y_slant=95>>1 (47)
//   Dash Jump (0x509497..0x5094BB):
//     X=286 (0x11E), Y=0
//   Standard Z gravity accel (0x6ED352, 0x6EE2C3, 0x6FA932): -1500 px/s^2 (0xFFFFFA24)
//   NOTE: Player takeoff vz (sub_1FB4D77) and getGravity (sub_1FCE845) live in .tvmp;
//         we use real PVF [jump power] (430) with EXE -1500 px/s^2 (peak h=61.6 px).
//   Hit delay / recovery (0x5062F0..0x5064BA, etc/etcparameter.etc):
//     PvE hitRecoveryMax=2000 (0x182C0D8), hitDelayMax=500ms (0x182C0E8),
//     hitDelayMin=0ms (0x182C0F8), standUpInvuln=500ms (0x182C108)
//     knockback linear decel = -speed * 1000 / hitDelayMs (0x5064AF: imul -1000)
const (
	WorldMinX = 60.0
	WorldMaxX = 1140.0
	WorldMinY = 300.0 // depth lane back (screen upper)
	WorldMaxY = 510.0 // depth lane front (screen lower)
	TickMs    = 1000.0 / 60.0
	Gravity   = 1500.0 // px/s^2 (0x6ED352 / 0x6EE2C3 / 0x6FA932: push -1500; push 2)

	ExeWalkSpeedX      = 143.0 // 0x8F,  flt_10D65C0
	ExeWalkSpeedXSlant = 119.0 // 0x77,  flt_10D65C4
	ExeWalkSpeedY      = 114.0 // 0x72,  flt_10D65B8
	ExeWalkSpeedYSlant = 95.0  // 0x5F,  flt_10D65BC

	ExeDashSpeedX      = 286.0 // 0x11E, flt_10D9C4C (2 * 143)
	ExeDashSpeedXSlant = 238.0 // 0xEE               (2 * 119)
	ExeDashSpeedY      = 136.0 // 0x88,  flt_10D9C48
	ExeDashSpeedYSlant = 114.0 // 0x72

	ExeAirSpeedY      = float64(int(ExeWalkSpeedY) >> 1)      // 57 (0x509663: sar eax, 1)
	ExeAirSpeedYSlant = float64(int(ExeWalkSpeedYSlant) >> 1) // 47 (0x509644: sar eax, 1)

	ExeHitRecoveryMaxPvE   = 2000 // 0x182C0D8, etcparameter.etc line 54
	ExeHitDelayTimeMaxPvE  = 500  // 0x182C0E8, etcparameter.etc line 55 (ms)
	ExeHitDelayTimeMinPvE  = 0    // 0x182C0F8, etcparameter.etc line 56 (ms)
	ExeStandUpInvulnMsPvE  = 500  // 0x182C108, etcparameter.etc line 57 (ms)
	ExeKnockbackDefaultSpd = 400  // 0x190, 0x506350 / 0x506378 (px/s)
	ExeKnockbackHeavySpd   = 800  // 0x320, 0x50632D (px/s)
	ExeHitstopScaleMs      = 333.0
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
	Frame  int
	RNG    LCG
	Player Actor
	Goblin Actor
	Events []Event

	// Derived real physics speeds from unpacked A12 DNF.exe + swordman.chr
	walkSpeedX      float64
	walkSpeedXSlant float64
	walkSpeedY      float64
	walkSpeedYSlant float64
	dashSpeedX      float64
	dashSpeedXSlant float64
	dashSpeedY      float64
	dashSpeedYSlant float64
	airSpeedY       float64
	airSpeedYSlant  float64
	jumpVelZ        float64
}

func NewWorld(data *CoreData) *World {
	w := &World{Data: data}
	jp := data.Swordman.Physics.JumpPower
	if jp <= 0 {
		jp = 430
	}
	// Exact A12 DNF.exe base movement speeds (getMoveSpeedRate = 1.0 baseline).
	w.walkSpeedX = ExeWalkSpeedX
	w.walkSpeedXSlant = ExeWalkSpeedXSlant
	w.walkSpeedY = ExeWalkSpeedY
	w.walkSpeedYSlant = ExeWalkSpeedYSlant
	w.dashSpeedX = ExeDashSpeedX
	w.dashSpeedXSlant = ExeDashSpeedXSlant
	w.dashSpeedY = ExeDashSpeedY
	w.dashSpeedYSlant = ExeDashSpeedYSlant
	w.airSpeedY = ExeAirSpeedY
	w.airSpeedYSlant = ExeAirSpeedYSlant
	// Real PVF swordman.chr [jump power] = 430 px/s takeoff (sub_1FB4D77 is .tvmp).
	w.jumpVelZ = jp
	w.Reset()
	return w
}

// exeHitDelayMs implements DNF.exe 0x5063D9..0x50647C (PvE mode) using etcparameter.etc constants.
func exeHitDelayMs(effectiveHitRecovery int, scale float64) int {
	hMin := ExeHitDelayTimeMinPvE
	hMax := ExeHitDelayTimeMaxPvE
	hRecMax := ExeHitRecoveryMaxPvE
	denom := hRecMax
	if denom < 1 {
		denom = 1
	}
	delta := (hMax - hMin) * (hRecMax - effectiveHitRecovery) / denom
	if delta < 0 {
		delta = 0
	}
	rawMs := hMin + delta
	// x87 __ftol truncation (0x506476..0x50647C: fild; fmul; call sub_F16A1C)
	return int(float64(rawMs) * scale)
}

// exeKnockbackAccel implements DNF.exe 0x5064AF..0x5064BA (linear decel to 0 over hitDelayMs).
func exeKnockbackAccel(speed float64, hitDelayMs int) float64 {
	if hitDelayMs <= 0 {
		return 0
	}
	return float64(int(speed)*(-1000)/hitDelayMs)
}

func (w *World) Reset() {
	w.Frame = 0
	w.RNG = LCG(0x1337A120)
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
		// Swordman basic attack1/2 weapon slash box (attack1/2.ani delegate hitbox to weapon slash overlay).
		bx = Box3D{X: 16, Y: -16, Z: 0, W: 112, H: 32, D: 92}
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
	halfW := 22
	halfH := 16
	height := 92
	if !isPlayer {
		halfW = 22
		halfH = 16
		height = 76
	}
	if a.State == StateDown {
		height = 28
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
	if p.State == StateAttack1 || p.State == StateAttack2 || p.State == StateAttack3 {
		if !p.AttackHitMask {
			if atkBox := w.activeAttackBox(p, true); atkBox != nil {
				hurt := w.hurtBox(g, false)
				if atkBox.Overlaps(hurt) {
					w.applyPlayerHit(p, g)
				}
			}
		}
	}

	// Clamp entities inside world lane
	clampWorld(p)
	clampWorld(g)

	return w.Snapshot()
}

func (w *World) applyPlayerHit(p, g *Actor) {
	p.AttackHitMask = true
	atkKey := "attack1"
	hitSfx := "kata_hit_01.wav"
	hitstop := 4
	baseDmg := 95
	if p.State == StateAttack2 {
		atkKey = "attack2"
		hitSfx = "kata_hit_02.wav"
		hitstop = 4
		baseDmg = 115
	} else if p.State == StateAttack3 {
		atkKey = "attack3"
		hitSfx = "kata_hit_02.wav"
		hitstop = 7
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
	p.Hitstop = hitstop
	g.Hitstop = hitstop

	// Knockback & launch from A12 .atk + DNF.exe 0x5062F0..0x5064BA hitstun/decel formulas.
	g.Facing = -p.Facing
	g.VY = 0

	// Compute real hitstun ms from etcparameter.etc [hit recovery max]/[hit delay time max/min].
	hitDelayMs := exeHitDelayMs(int(w.Data.Goblin.HitRecovery), 1.0)
	if hitDelayMs < 30 {
		hitDelayMs = 30 // 0x506371 minimum reaction delay
	}
	hitstunTicks := int(math.Ceil(float64(hitDelayMs) / TickMs))

	// Base push speed scaled from EXE reaction class (0x50632D=800, 0x506350/0x506378=400)
	// modulated by real PVF .atk [push aside] (swordman attack1/2=30, attack3=40).
	push := info.PushAside * 3.6
	if push <= 0 {
		push = float64(ExeKnockbackDefaultSpd)
	}
	g.VX = float64(p.Facing) * push
	g.KnockbackAccel = exeKnockbackAccel(g.VX, hitDelayMs)

	if info.LiftUp > 0 && (info.Reaction == "down" || !g.Grounded) {
		// Launch arc from real PVF [lift up]=300 against EXE Gravity=1500 (peak h=75px w/ 1.58 scale).
		g.VZ = info.LiftUp * 1.58
		g.Grounded = false
		g.Hitstun = hitstunTicks
		setState(g, StateHit, "damage1")
	} else if info.Reaction == "down" {
		g.VZ = 300
		g.Grounded = false
		g.Hitstun = hitstunTicks
		setState(g, StateDown, "down")
	} else {
		g.Hitstun = hitstunTicks
		setState(g, StateHit, "damage1")
	}

	w.Events = append(w.Events, Event{Kind: "sfx", Name: hitSfx, X: g.X, Y: g.Y, Z: g.Z})
	w.Events = append(w.Events, Event{Kind: "hit", Name: atkKey, X: g.X, Y: g.Y, Z: g.Z + 40, Damage: dmg})
}

func (w *World) stepPlayer(input, pressed uint32) {
	p := &w.Player
	dt := TickMs / 1000.0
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
			isSlant := dx != 0 && dy != 0
			if wantDash || (p.State == StateDash && dx != 0) {
				if isSlant {
					p.VX = dx * w.dashSpeedXSlant
					p.VY = dy * w.dashSpeedYSlant
				} else {
					p.VX = dx * w.dashSpeedX
					p.VY = dy * w.dashSpeedY
				}
				if p.State != StateDash {
					setState(p, StateDash, "dash")
				}
			} else {
				if isSlant {
					p.VX = dx * w.walkSpeedXSlant
					p.VY = dy * w.walkSpeedYSlant
				} else {
					p.VX = dx * w.walkSpeedX
					p.VY = dy * w.walkSpeedY
				}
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
		// Exact DNF.exe jump air control:
		//   DashJump (0x509497): X=286, Y=0
		//   Normal   (0x5095CF): X=143/119, Y=57/47 (walkY >> 1)
		if p.DashJump {
			p.VX = dx * w.dashSpeedX
			p.VY = 0
		} else if dx != 0 && dy != 0 {
			p.VX = dx * w.walkSpeedXSlant
			p.VY = dy * w.airSpeedYSlant
		} else {
			p.VX = dx * w.walkSpeedX
			p.VY = dy * w.airSpeedY
		}
		if dx != 0 {
			p.Facing = sign(dx)
		}
		p.VZ -= Gravity * dt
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
	dt := TickMs / 1000.0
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
			g.VX *= 0.92
		}
		if !g.Grounded || g.VZ != 0 {
			g.VZ -= Gravity * dt
			g.Z += g.VZ * dt
			if g.Z <= 0 {
				g.Z = 0
				if g.VZ < -180 {
					// Ground bounce!
					g.VZ = -g.VZ * 0.32
					g.VX *= 0.65
					setState(g, StateDown, "down")
					g.DownTicks = 48
				} else {
					g.VZ = 0
					g.Grounded = true
					setState(g, StateDown, "down")
					g.DownTicks = 42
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
		g.VX *= 0.82
		if !g.Grounded || g.VZ != 0 {
			g.VZ -= Gravity * dt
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
				// etcparameter.etc line 57: [stand up invincible time] 500ms PvE (30 ticks)
				g.InvulnTicks = int(math.Round(float64(ExeStandUpInvulnMsPvE) / TickMs))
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
	a.AnimElapsedMs += TickMs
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
