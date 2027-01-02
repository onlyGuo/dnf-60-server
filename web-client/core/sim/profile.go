package sim

// 线 A：版本化物理/受击 profile（Go 侧）。
// 数据以 go:embed 从与 TS 同源的 JSON 读取：
//   profiles/ch12.profile.json —— t6 的 dnf/version-profile/1 A12 基线（engine 段）
//   profiles/ch12.lineA.json   —— 线 A 补充校准项（hitstop/hitStopRaw/decaySwitch/floatRandom/... provisional）
// TS 侧镜像：web-client/src/data/physicsProfile.ts（公式必须逐条一致，由 tests/physics 对拍）。

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
)

//go:embed profiles/ch12.profile.json
var embeddedCh12ProfileJSON []byte

//go:embed profiles/ch12.lineA.json
var embeddedCh12LineAJSON []byte

// Speed4 对应 schema $defs/speed4（px/s，1000 千分比 = 1.0 倍率基线）。
type Speed4 struct {
	X      float64
	XSlant float64
	Y      float64
	YSlant float64
}

type speed4JSON struct {
	X      float64 `json:"x"`
	XSlant float64 `json:"xSlant"`
	Y      float64 `json:"y"`
	YSlant float64 `json:"ySlant"`
}

// PvePvp 对应 schema $defs/pvePvp。pvp 值来自 t6 示例档案，注明 provisional（t1 §1.3 称 PvP 未知）。
type PvePvp struct {
	Pve float64
	Pvp float64
}

type pvePvpJSON struct {
	Pve float64 `json:"pve"`
	Pvp float64 `json:"pvp"`
}

type MovementProfile struct {
	Walk           Speed4
	Dash           Speed4
	AirYDivisor    float64
	DashJumpX      float64
	SpeedRateScale float64
	// SpeedRateMax 仅保留字段（A12 1.0 是基类虚槽桩返回值；25 槽累加路径无上限证据，不做 clamp）。
	SpeedRateMax float64
}

type PhysicsConst struct {
	Gravity       float64
	JumpVzFromPvf bool
}

type HitProfile struct {
	RecoveryMax         PvePvp
	DelayMaxMs          PvePvp
	DelayMinMs          PvePvp
	StandUpInvincibleMs PvePvp
	KnockbackDefault    float64
	KnockbackHeavy      float64
	HitstopScaleMs      float64
	KnockbackDecelPerMs float64
	BounceFactor        float64
}

type LineAExtras struct {
	HitStopRawValue  float64
	HitStopRawUncert bool
	HitstopTicks     int
	HitstopUncertain bool
	DecaySwitch      bool
	FloatRandomVert  [2]float64
	FloatRandomHorz  [2]float64
	FloatRandomOn    bool
	LiftUpVzScale      float64
	GroundBounceOn     bool
	GroundBounceFactor float64
	GroundBounceThresh float64
	DownFriction       float64
	HitGroundFriction  float64
	HorizBounceLand    bool
	DownTicks          int
	SpecialReact3    bool
	JumpVzFallback   float64
	ActionWalkFactor float64
	BackstepVxTick   float64
	BackstepVzTick   float64
	// Hitboxes（可配置 hitbox/hurtbox 缺省表；provisional）。
	PlayerAttackDepth    int
	PlayerAttackZMin     int
	MobHurtHeightDefault int
	MobHurtHeightDown    int
	PlayerHurtHalfW      int
	PlayerHurtHalfH      int
	PlayerHurtHeight     int
	MobHurtHalfW         int
	MobHurtHalfH         int
	PlayerAttack1Box     Box3D // 定义见 data.go
	PlayerAttack2Box     Box3D
}

type PhysicsProfile struct {
	ProfileID string
	TickHz    float64
	Movement  MovementProfile
	Physics   PhysicsConst
	Hit       HitProfile
	LineA     LineAExtras
	Warnings  []string
}

type engineMovementJSON struct {
	Walk           speed4JSON `json:"walk"`
	Dash           speed4JSON `json:"dash"`
	AirYDivisor    *float64   `json:"airYDivisor"`
	DashJumpX      *float64   `json:"dashJumpX"`
	SpeedRateScale *float64   `json:"speedRateScale"`
	SpeedRateMax   *float64   `json:"speedRateMax"`
}

type enginePhysicsJSON struct {
	Gravity       *float64 `json:"gravity"`
	JumpVzFromPvf *bool    `json:"jumpVzFromPvf"`
}

type engineHitJSON struct {
	RecoveryMax         *pvePvpJSON `json:"recoveryMax"`
	DelayMaxMs          *pvePvpJSON `json:"delayMaxMs"`
	DelayMinMs          *pvePvpJSON `json:"delayMinMs"`
	StandUpInvincibleMs *pvePvpJSON `json:"standUpInvincibleMs"`
	KnockbackDefault    *float64    `json:"knockbackDefault"`
	KnockbackHeavy      *float64    `json:"knockbackHeavy"`
	HitstopScaleMs      *float64    `json:"hitstopScaleMs"`
	KnockbackDecelPerMs *float64    `json:"knockbackDecelPerMs"`
	BounceFactor        *float64    `json:"bounceFactor"`
}

type engineJSON struct {
	TickHz   *float64            `json:"tickHz"`
	Movement *engineMovementJSON `json:"movement"`
	Physics  *enginePhysicsJSON  `json:"physics"`
	Hit      *engineHitJSON      `json:"hit"`
}

type rawProfileJSON struct {
	ProfileID string      `json:"profileId"`
	Status    string      `json:"status"`
	Engine    *engineJSON `json:"engine"`
}

type rawLineAJSON struct {
	HitStopRaw *struct {
		Value     *float64 `json:"value"`
		Uncertain bool     `json:"uncertain"`
	} `json:"hitStopRaw"`
	Hitstop *struct {
		Ticks     *int `json:"ticks"`
		Uncertain bool `json:"uncertain"`
	} `json:"hitstop"`
	DecaySwitch *struct {
		Value *bool `json:"value"`
	} `json:"decaySwitch"`
	FloatRandom *struct {
		Vertical   []float64 `json:"vertical"`
		Horizontal []float64 `json:"horizontal"`
		Enabled    *bool     `json:"enabled"`
	} `json:"floatRandom"`
	LiftUpVz *struct {
		Scale *float64 `json:"scale"`
	} `json:"liftUpVz"`
	GroundBounce *struct {
		Enabled   *bool    `json:"enabled"`
		Factor    *float64 `json:"factor"`
		Threshold *float64 `json:"threshold"`
	} `json:"groundBounce"`
	DownFriction        *float64 `json:"downFriction"`
	HitGroundedFriction *float64 `json:"hitGroundedFriction"`
	DroppedGravity      *struct {
		Value *float64 `json:"value"`
	} `json:"droppedItemGravityPxPerSecSq"`
	ProjectileGravity *struct {
		Stinger *float64 `json:"stinger"`
		Grenade *float64 `json:"grenade"`
	} `json:"projectileGravityPxPerSecSq"`
	Invuln *struct {
		OnCharacterLiveMs *float64 `json:"onCharacterLiveMs"`
		GrabMs            *float64 `json:"grabMs"`
		GrabLoopMs        *float64 `json:"grabLoopMs"`
		MonsterHitMs      *float64 `json:"monsterHitMs"`
	} `json:"invuln"`
	Fallbacks *struct {
		HitRecoveryMs      *float64 `json:"hitRecoveryMs"`
		HitstunAfterHitMs  *float64 `json:"hitstunAfterHitMs"`
	} `json:"fallbacks"`
	HorizontalBounce *struct {
		EnabledOnLand *bool `json:"enabledOnLand"`
	} `json:"horizontalBounce"`
	DownTicks *struct {
		Value *int `json:"value"`
	} `json:"downTicks"`
	SpecialReaction3 *struct {
		Enabled *bool `json:"enabled"`
	} `json:"specialReaction3"`
	JumpVzFallback *struct {
		Value *float64 `json:"value"`
	} `json:"jumpVzFallbackPxPerSec"`
	ActionWalkFactor *float64 `json:"actionWalkSpeedFactor"`
	Backstep         *struct {
		RecoilVxPerTick *float64 `json:"recoilVxPerTick"`
		VzPerTick       *float64 `json:"vzPerTick"`
	} `json:"backstep"`
	Hitboxes *struct {
		PlayerAttackDepth    *int     `json:"playerAttackDepth"`
		PlayerAttackZMin     *int     `json:"playerAttackZMin"`
		MobHurtHeightDefault *int     `json:"mobHurtHeightDefault"`
		MobHurtHeightDown    *int     `json:"mobHurtHeightDown"`
		PlayerHurtHalfW      *int     `json:"playerHurtHalfW"`
		PlayerHurtHalfH      *int     `json:"playerHurtHalfH"`
		PlayerHurtHeight     *int     `json:"playerHurtHeight"`
		MobHurtHalfW         *int     `json:"mobHurtHalfW"`
		MobHurtHalfH         *int     `json:"mobHurtHalfH"`
		PlayerAttack1Box     *box3dJ  `json:"playerAttack1Fallback"`
		PlayerAttack2Box     *box3dJ  `json:"playerAttack2Fallback"`
	} `json:"hitboxes"`
}

type box3dJ struct {
	X int `json:"x"`
	Y int `json:"y"`
	Z int `json:"z"`
	W int `json:"w"`
	H int `json:"h"`
	D int `json:"d"`
}

func f64Or(p *float64, d float64, warnings *[]string, name string) float64 {
	if p == nil {
		*warnings = append(*warnings, name+" 缺失：使用显式 provisional 默认")
		return d
	}
	return *p
}

// ParsePhysicsProfile 解析 dnf/version-profile/1 档案 JSON 的 engine 段 + 线 A 补充项。
// mode: "exact"（engine 完整）/ "pvf-only"（engine=null，禁止套用 A12 常量）。
func ParsePhysicsProfile(profileJSON, lineAJSON []byte) (*PhysicsProfile, string, []string, error) {
	warnings := []string{}
	var raw rawProfileJSON
	if err := json.Unmarshal(profileJSON, &raw); err != nil {
		return nil, "rejected", warnings, fmt.Errorf("profile JSON 解析失败: %w", err)
	}
	if raw.ProfileID == "" {
		return nil, "rejected", warnings, fmt.Errorf("profile 缺少 profileId")
	}
	if raw.Engine == nil {
		warnings = append(warnings, fmt.Sprintf("profile %s engine=null：未校准，pvf-only（不套用 A12 常量）", raw.ProfileID))
		return nil, "pvf-only", warnings, nil
	}
	e := raw.Engine
	if e.TickHz == nil || *e.TickHz <= 0 || *e.TickHz > 240 {
		return nil, "pvf-only", warnings, fmt.Errorf("%s.engine.tickHz 非法", raw.ProfileID)
	}
	if e.Movement == nil || e.Physics == nil || e.Hit == nil {
		return nil, "pvf-only", warnings, fmt.Errorf("%s.engine 缺少 movement/physics/hit", raw.ProfileID)
	}
	mv := e.Movement
	for _, f := range []*float64{mv.AirYDivisor, mv.DashJumpX, mv.SpeedRateScale, mv.SpeedRateMax} {
		if f == nil {
			return nil, "pvf-only", warnings, fmt.Errorf("%s.engine.movement 缺字段", raw.ProfileID)
		}
	}
	if *mv.AirYDivisor <= 0 || *mv.SpeedRateScale <= 0 {
		return nil, "pvf-only", warnings, fmt.Errorf("%s.engine.movement 非法", raw.ProfileID)
	}
	if e.Physics.Gravity == nil || e.Physics.JumpVzFromPvf == nil {
		return nil, "pvf-only", warnings, fmt.Errorf("%s.engine.physics 缺字段", raw.ProfileID)
	}
	h := e.Hit
	if h.RecoveryMax == nil || h.DelayMaxMs == nil || h.DelayMinMs == nil || h.StandUpInvincibleMs == nil ||
		h.KnockbackDefault == nil || h.KnockbackHeavy == nil || h.HitstopScaleMs == nil || h.KnockbackDecelPerMs == nil || h.BounceFactor == nil {
		return nil, "pvf-only", warnings, fmt.Errorf("%s.engine.hit 缺字段", raw.ProfileID)
	}

	prof := &PhysicsProfile{ProfileID: raw.ProfileID, TickHz: *e.TickHz}
	prof.Movement = MovementProfile{
		Walk:           Speed4{X: mv.Walk.X, XSlant: mv.Walk.XSlant, Y: mv.Walk.Y, YSlant: mv.Walk.YSlant},
		Dash:           Speed4{X: mv.Dash.X, XSlant: mv.Dash.XSlant, Y: mv.Dash.Y, YSlant: mv.Dash.YSlant},
		AirYDivisor:    *mv.AirYDivisor,
		DashJumpX:      *mv.DashJumpX,
		SpeedRateScale: *mv.SpeedRateScale,
		SpeedRateMax:   *mv.SpeedRateMax,
	}
	prof.Physics = PhysicsConst{Gravity: *e.Physics.Gravity, JumpVzFromPvf: *e.Physics.JumpVzFromPvf}
	prof.Hit = HitProfile{
		RecoveryMax:         PvePvp{Pve: h.RecoveryMax.Pve, Pvp: h.RecoveryMax.Pvp},
		DelayMaxMs:          PvePvp{Pve: h.DelayMaxMs.Pve, Pvp: h.DelayMaxMs.Pvp},
		DelayMinMs:          PvePvp{Pve: h.DelayMinMs.Pve, Pvp: h.DelayMinMs.Pvp},
		StandUpInvincibleMs: PvePvp{Pve: h.StandUpInvincibleMs.Pve, Pvp: h.StandUpInvincibleMs.Pvp},
		KnockbackDefault:    *h.KnockbackDefault,
		KnockbackHeavy:      *h.KnockbackHeavy,
		HitstopScaleMs:      *h.HitstopScaleMs,
		KnockbackDecelPerMs: *h.KnockbackDecelPerMs,
		BounceFactor:        *h.BounceFactor,
	}

	// 线 A 补充项（显式 provisional 默认；缺失告警，不静默取 A12 实证）。
	la := LineAExtras{
		HitStopRawValue:      60,
		HitStopRawUncert:     true,
		HitstopTicks:         0,
		HitstopUncertain:     true,
		DecaySwitch:          true,
		FloatRandomVert:      [2]float64{0.8, 1.2},
		FloatRandomHorz:      [2]float64{0.9, 1.1},
		FloatRandomOn:        true,
		LiftUpVzScale:        1.0,
		GroundBounceOn:       false,
		GroundBounceFactor:   0.32,
		GroundBounceThresh:   -180,
		DownFriction:         0.82,
		HitGroundFriction:    0.92,
		HorizBounceLand:      true,
		DownTicks:            42,
		SpecialReact3:        false,
		JumpVzFallback:       430,
		ActionWalkFactor:     0.78,
		BackstepVxTick:       4.4,
		BackstepVzTick:       4.2,
		PlayerAttackDepth:    92,
		PlayerAttackZMin:     0,
		MobHurtHeightDefault: 76,
		MobHurtHeightDown:    28,
		PlayerHurtHalfW:      22,
		PlayerHurtHalfH:      16,
		PlayerHurtHeight:     92,
		MobHurtHalfW:         22,
		MobHurtHalfH:         16,
		PlayerAttack1Box:     Box3D{X: 16, Y: -16, Z: 0, W: 112, H: 32, D: 92},
		PlayerAttack2Box:     Box3D{X: 16, Y: -16, Z: 0, W: 112, H: 32, D: 92},
	}
	var extras rawLineAJSON
	if len(lineAJSON) > 0 {
		if err := json.Unmarshal(lineAJSON, &extras); err != nil {
			warnings = append(warnings, "lineA JSON 解析失败：使用显式 provisional 默认")
			extras = rawLineAJSON{}
		}
	} else {
		warnings = append(warnings, "lineA 补充项缺失：使用显式 provisional 默认（待 t4 校准）")
	}
	if extras.HitStopRaw != nil && extras.HitStopRaw.Value != nil {
		la.HitStopRawValue = *extras.HitStopRaw.Value
		la.HitStopRawUncert = extras.HitStopRaw.Uncertain
	} else {
		warnings = append(warnings, "lineA.hitStopRaw 缺失：使用显式暂定默认 60（provisional/工具默认/待 t4 校准）")
	}
	if extras.Hitstop != nil && extras.Hitstop.Ticks != nil {
		la.HitstopTicks = *extras.Hitstop.Ticks
		la.HitstopUncertain = extras.Hitstop.Uncertain
	} else {
		warnings = append(warnings, "lineA.hitstop 缺失：独立顿帧默认不启用（provisional/待 t4 校准）")
	}
	if extras.DecaySwitch != nil && extras.DecaySwitch.Value != nil {
		la.DecaySwitch = *extras.DecaySwitch.Value
	} else {
		warnings = append(warnings, "lineA.decaySwitch 缺失：默认 true（语义待确认）")
	}
	if extras.FloatRandom != nil {
		if len(extras.FloatRandom.Vertical) == 2 {
			la.FloatRandomVert = [2]float64{extras.FloatRandom.Vertical[0], extras.FloatRandom.Vertical[1]}
		}
		if len(extras.FloatRandom.Horizontal) == 2 {
			la.FloatRandomHorz = [2]float64{extras.FloatRandom.Horizontal[0], extras.FloatRandom.Horizontal[1]}
		}
		if extras.FloatRandom.Enabled != nil {
			la.FloatRandomOn = *extras.FloatRandom.Enabled
		}
	}
	if extras.LiftUpVz != nil && extras.LiftUpVz.Scale != nil {
		la.LiftUpVzScale = *extras.LiftUpVz.Scale
	} else {
		warnings = append(warnings, "lineA.liftUpVz 缺失：使用显式 provisional 默认 scale=1.0（待 t4）")
	}
	if extras.GroundBounce != nil {
		if extras.GroundBounce.Enabled != nil {
			la.GroundBounceOn = *extras.GroundBounce.Enabled
		}
		la.GroundBounceFactor = f64Or(extras.GroundBounce.Factor, 0.32, &warnings, "lineA.groundBounce.factor")
		la.GroundBounceThresh = f64Or(extras.GroundBounce.Threshold, -180, &warnings, "lineA.groundBounce.threshold")
	} else {
		warnings = append(warnings, "lineA.groundBounce 缺失：Z 轴落地弹跳默认禁用（无 PC 证据）")
	}
	la.DownFriction = f64Or(extras.DownFriction, 0.82, &warnings, "lineA.downFriction")
	la.HitGroundFriction = f64Or(extras.HitGroundedFriction, 0.92, &warnings, "lineA.hitGroundedFriction")
	if extras.HorizontalBounce != nil && extras.HorizontalBounce.EnabledOnLand != nil {
		la.HorizBounceLand = *extras.HorizontalBounce.EnabledOnLand
	}
	if extras.DownTicks != nil && extras.DownTicks.Value != nil {
		la.DownTicks = *extras.DownTicks.Value
	}
	if extras.SpecialReaction3 != nil && extras.SpecialReaction3.Enabled != nil {
		la.SpecialReact3 = *extras.SpecialReaction3.Enabled
	}
	if extras.JumpVzFallback != nil {
		la.JumpVzFallback = f64Or(extras.JumpVzFallback.Value, 430, &warnings, "lineA.jumpVzFallbackPxPerSec")
	}
	if extras.ActionWalkFactor != nil {
		la.ActionWalkFactor = *extras.ActionWalkFactor
	}
	if extras.Backstep != nil {
		if extras.Backstep.RecoilVxPerTick != nil {
			la.BackstepVxTick = *extras.Backstep.RecoilVxPerTick
		}
		if extras.Backstep.VzPerTick != nil {
			la.BackstepVzTick = *extras.Backstep.VzPerTick
		}
	}
	if extras.Hitboxes != nil {
		hb := extras.Hitboxes
		intOr := func(p *int, d int, name string) int {
			if p == nil {
				warnings = append(warnings, name+" 缺失：使用显式 provisional 默认")
				return d
			}
			return *p
		}
		la.PlayerAttackDepth = intOr(hb.PlayerAttackDepth, la.PlayerAttackDepth, "lineA.hitboxes.playerAttackDepth")
		la.PlayerAttackZMin = intOr(hb.PlayerAttackZMin, la.PlayerAttackZMin, "lineA.hitboxes.playerAttackZMin")
		la.MobHurtHeightDefault = intOr(hb.MobHurtHeightDefault, la.MobHurtHeightDefault, "lineA.hitboxes.mobHurtHeightDefault")
		la.MobHurtHeightDown = intOr(hb.MobHurtHeightDown, la.MobHurtHeightDown, "lineA.hitboxes.mobHurtHeightDown")
		la.PlayerHurtHalfW = intOr(hb.PlayerHurtHalfW, la.PlayerHurtHalfW, "lineA.hitboxes.playerHurtHalfW")
		la.PlayerHurtHalfH = intOr(hb.PlayerHurtHalfH, la.PlayerHurtHalfH, "lineA.hitboxes.playerHurtHalfH")
		la.PlayerHurtHeight = intOr(hb.PlayerHurtHeight, la.PlayerHurtHeight, "lineA.hitboxes.playerHurtHeight")
		la.MobHurtHalfW = intOr(hb.MobHurtHalfW, la.MobHurtHalfW, "lineA.hitboxes.mobHurtHalfW")
		la.MobHurtHalfH = intOr(hb.MobHurtHalfH, la.MobHurtHalfH, "lineA.hitboxes.mobHurtHalfH")
		boxOr := func(p *box3dJ, d Box3D, name string) Box3D {
			if p == nil {
				warnings = append(warnings, name+" 缺失：使用显式 provisional 默认")
				return d
			}
			return Box3D{X: p.X, Y: p.Y, Z: p.Z, W: p.W, H: p.H, D: p.D}
		}
		la.PlayerAttack1Box = boxOr(hb.PlayerAttack1Box, la.PlayerAttack1Box, "lineA.hitboxes.playerAttack1Fallback")
		la.PlayerAttack2Box = boxOr(hb.PlayerAttack2Box, la.PlayerAttack2Box, "lineA.hitboxes.playerAttack2Fallback")
	}
	prof.LineA = la
	prof.Warnings = warnings
	return prof, "exact", warnings, nil
}

// LoadEmbeddedCh12Profile 读取嵌入的 A12/ch12 profile（与 TS 的 DEFAULT_PHYSICS_PROFILE 同一份数据）。
func LoadEmbeddedCh12Profile() (*PhysicsProfile, error) {
	prof, mode, _, err := ParsePhysicsProfile(embeddedCh12ProfileJSON, embeddedCh12LineAJSON)
	if err != nil {
		return nil, err
	}
	if prof == nil || mode != "exact" {
		return nil, fmt.Errorf("ch12 profile 不可用（mode=%s）", mode)
	}
	return prof, nil
}

// ---- 纯物理公式（与 web-client/src/data/physicsProfile.ts 逐条一致） ----

// GetMoveSpeedRate 层 A：1.0 + Σ slots（<25）。slotsByAxis 可为 nil → 1.0（25 槽来源未追）；
// 不做上限 clamp（speedRateMax 仅保留字段）。
func GetMoveSpeedRate(slotsByAxis map[int][]float64, axis int) float64 {
	if axis > 1 {
		return 1.0
	}
	rate := 1.0
	if slotsByAxis == nil {
		return rate
	}
	slots := slotsByAxis[axis]
	for i := 0; i < 25 && i < len(slots); i++ {
		if !math.IsNaN(slots[i]) && !math.IsInf(slots[i], 0) {
			rate += slots[i]
		}
	}
	return rate
}

// MoveAttrScale 层 B：s = attr * speedRateScale（0x505580）；attr<=0 → 1.0（未收属性包前不启用倍率）。
func MoveAttrScale(attrMoveSpeed, speedRateScale float64) float64 {
	if math.IsNaN(attrMoveSpeed) || math.IsInf(attrMoveSpeed, 0) || attrMoveSpeed <= 0 {
		return 1.0
	}
	return attrMoveSpeed * speedRateScale
}

// ComputeMoveVelocity 按轴取表的移动速度（px/s，带方向）。
// mode: "walk" | "dash" | "air"（普通跳空中，X=行走表、Y=walk>>1）| "dashJump"（X=dashJumpX、Y=0）。
func ComputeMoveVelocity(p *PhysicsProfile, dx, dy int, mode string, rate0, rate1, attrScale float64) (float64, float64) {
	slant := dx != 0 && dy != 0
	var baseX, baseY float64
	switch mode {
	case "dashJump":
		baseX = p.Movement.DashJumpX
		baseY = 0
	case "air":
		if slant {
			baseX = p.Movement.Walk.XSlant
		} else {
			baseX = p.Movement.Walk.X
		}
		// PC：Y = walkY >> 1（正数 sar 1 = floor）；X 不折半。
		y := math.Floor(p.Movement.Walk.Y / p.Movement.AirYDivisor)
		ySlant := math.Floor(p.Movement.Walk.YSlant / p.Movement.AirYDivisor)
		if slant {
			baseY = ySlant
		} else {
			baseY = y
		}
	case "dash":
		if slant {
			baseX, baseY = p.Movement.Dash.XSlant, p.Movement.Dash.YSlant
		} else {
			baseX, baseY = p.Movement.Dash.X, p.Movement.Dash.Y
		}
	default: // walk
		if slant {
			baseX, baseY = p.Movement.Walk.XSlant, p.Movement.Walk.YSlant
		} else {
			baseX, baseY = p.Movement.Walk.X, p.Movement.Walk.Y
		}
	}
	var vx, vy float64
	if dx != 0 {
		vx = float64(dx) * baseX * rate0 * attrScale
	}
	if dy != 0 {
		vy = float64(dy) * baseY * rate1 * attrScale
	}
	return vx, vy
}

// ReactionClass [damage reaction] → v2[2]（t2 §2.2）：none=0/damage=1/down=2/damage except human=3。
func ReactionClass(reaction string) int {
	switch reaction {
	case "damage":
		return 1
	case "down":
		return 2
	case "damage except human":
		return 3
	}
	return 0
}

// HitParamsInput 是 ComputeHitReaction 的入参（v2[] 语义，t1 §5.1）。
type HitParamsInput struct {
	ReactionClass  int
	ForceZeroMove  int // v2[3]!=0 → 禁止位移
	HitStopRaw     float64
	HitRecovery    float64
	ExplicitDelay  int // v2[6] != 0 → 覆盖 delay（ms）
	ReactionMarker int // -1 特殊：0 速度、30ms（不来自 .atk 映射）
	Mode           string // "pve" | "pvp"
}

type HitResult struct {
	Speed         float64
	DelayMs       int
	Accel         float64
	DecayEnabled  bool
	Branch        string
	Warnings      []string
}

// ComputeHitReaction 是 sub_5062F0（0x5062F0，t1 §5.2）的完整分支实现。详见 TS 同名注释。
func ComputeHitReaction(p *PhysicsProfile, in HitParamsInput) HitResult {
	warnings := []string{}
	h := p.Hit
	s := in.HitStopRaw * 0.01
	speed := h.KnockbackDefault
	delay := 0
	branch := "else-base"
	cls := in.ReactionClass

	if cls == 1 {
		speed = h.KnockbackHeavy
		delay = int(math.Trunc(s * h.HitstopScaleMs))
		branch = "reaction1"
	} else if cls == 2 {
		speed = h.KnockbackDefault
		delay = int(math.Trunc(s * h.HitstopScaleMs))
		branch = "reaction2"
	} else {
		if cls == 3 {
			if p.LineA.SpecialReact3 {
				warnings = append(warnings, "reaction=3 (damage except human)：specialReaction3 启用但 sub_56CE30 未反编译，仍按 else 分支计算")
			} else {
				warnings = append(warnings, "reaction=3 (damage except human)：sub_56CE30 未反编译，specialReaction3 缺省未启用，按 else 分支计算并告警（provisional）")
			}
		}
		if in.ForceZeroMove != 0 {
			speed = 0
			delay = 0
			branch = "else-zero"
		} else if in.ReactionMarker == -1 {
			speed = 0
			delay = 30
			branch = "else-minus1"
		} else {
			speed = h.KnockbackDefault
			base := 150
			if in.ExplicitDelay != 0 {
				delay = in.ExplicitDelay
			} else {
				var dmin, dmax, rmax float64
				if in.Mode == "pvp" {
					dmin, dmax, rmax = h.DelayMinMs.Pvp, h.DelayMaxMs.Pvp, h.RecoveryMax.Pvp
				} else {
					dmin, dmax, rmax = h.DelayMinMs.Pve, h.DelayMaxMs.Pve, h.RecoveryMax.Pve
				}
				denom := math.Max(rmax, 1)
				num := (rmax - in.HitRecovery) * (dmax - dmin)
				interp := 0.0
				if num/denom > 0 {
					interp = num / denom
				}
				interpDelay := int(math.Trunc((dmin + interp) * s))
				if interpDelay < base {
					delay = interpDelay
				} else {
					delay = base
				}
			}
			branch = "else-base"
		}
	}

	accel := 0.0
	decay := p.LineA.DecaySwitch
	if decay {
		if delay != 0 {
			// -1000 * speed / delay 的整数截断（向零）
			accel = math.Trunc(-h.KnockbackDecelPerMs * speed / float64(delay))
		}
	} else {
		speed = 0
		accel = 0
	}
	return HitResult{Speed: speed, DelayMs: delay, Accel: accel, DecayEnabled: decay, Branch: branch, Warnings: warnings}
}

// BounceHorizontal X 轴水平反弹：vx = trunc(vx × bounceFactor)（0x5075B8，A12 -0.2，向零截断）。
func BounceHorizontal(vx, bounceFactor float64) float64 {
	return math.Trunc(vx * bounceFactor)
}

// StandUpInvincibleTicks 起身无敌 tick = round(standUpInvincibleMs[mode] / tickMs)。
func StandUpInvincibleTicks(p *PhysicsProfile, mode string) int {
	ms := p.Hit.StandUpInvincibleMs.Pve
	if mode == "pvp" {
		ms = p.Hit.StandUpInvincibleMs.Pvp
	}
	tickMs := 1000.0 / p.TickHz
	return int(math.Round(ms / tickMs))
}
