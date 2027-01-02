package sim

// 线 A：物理公式探针（供 wasm 导出与 TS 侧 tests/physics 跨内核一致性对拍）。
// 所有函数都只依赖 PhysicsProfile，与 sim.go 的实际运行逻辑共用同一批 Compute*/Get*/Move* 函数，
// 因此对拍证明的是「TS 纯函数（physicsProfile.ts）与 Go 内核（profile.go）读同一份 profile 得出同一结果」。

import "encoding/json"

type hitProbeInput struct {
	ReactionClass  int     `json:"reactionClass"`
	ForceZeroMove  int     `json:"forceZeroMove"`
	HitStopRaw     float64 `json:"hitStopRaw"`
	HitRecovery    float64 `json:"hitRecovery"`
	ExplicitDelay  int     `json:"explicitDelay"`
	ReactionMarker int     `json:"reactionMarker"`
	Mode           string  `json:"mode"`
}

type moveProbeInput struct {
	Dx        int     `json:"dx"`
	Dy        int     `json:"dy"`
	Mode      string  `json:"mode"`
	Rate0     float64 `json:"rate0"`
	Rate1     float64 `json:"rate1"`
	AttrScale float64 `json:"attrScale"`
}

type physicsProbeArgs struct {
	ProfileJSON string          `json:"profileJson"`
	LineAJSON   string          `json:"lineAJson"`
	Kind        string          `json:"kind"`
	Mode        string          `json:"mode,omitempty"`
	Hit         *hitProbeInput  `json:"hit,omitempty"`
	Move        *moveProbeInput `json:"move,omitempty"`
	Vx          float64         `json:"vx"`
	Slots       map[string][]float64 `json:"slots,omitempty"`
}

type physicsProbeResult struct {
	Kind          string    `json:"kind"`
	Speed         float64   `json:"speed"`
	DelayMs       int       `json:"delayMs"`
	Accel         float64   `json:"accel"`
	Branch        string    `json:"branch"`
	Warnings      []string  `json:"warnings"`
	Vx            float64   `json:"vx"`
	Vy            float64   `json:"vy"`
	Rate          float64   `json:"rate"`
	AttrScale     float64   `json:"attrScale"`
	InvulnTicks   int       `json:"invulnTicks"`
	Bounce        float64   `json:"bounce"`
	DecayEnabled  bool      `json:"decayEnabled"`
	Error         string    `json:"error,omitempty"`
}

// PhysicsProbe 以 JSON 入参执行一次纯公式计算并返回 JSON 结果（wasm 导出 api.physicsProbe）。
func PhysicsProbe(argsJSON string) string {
	var args physicsProbeArgs
	if err := json.Unmarshal([]byte(argsJSON), &args); err != nil {
		b, _ := json.Marshal(physicsProbeResult{Kind: args.Kind, Error: "args 解析失败: " + err.Error()})
		return string(b)
	}
	var prof *PhysicsProfile
	var err error
	if args.ProfileJSON != "" {
		prof, _, _, err = ParsePhysicsProfile([]byte(args.ProfileJSON), []byte(args.LineAJSON))
		if err != nil {
			b, _ := json.Marshal(physicsProbeResult{Kind: args.Kind, Error: "profile 解析失败: " + err.Error()})
			return string(b)
		}
	} else {
		prof, err = LoadEmbeddedCh12Profile()
		if err != nil {
			b, _ := json.Marshal(physicsProbeResult{Kind: args.Kind, Error: err.Error()})
			return string(b)
		}
	}
	if prof == nil {
		b, _ := json.Marshal(physicsProbeResult{Kind: args.Kind, Error: "profile engine=null (pvf-only)"})
		return string(b)
	}

	var res physicsProbeResult
	res.Kind = args.Kind
	switch args.Kind {
	case "hit":
		if args.Hit == nil {
			res.Error = "hit 入参缺失"
			break
		}
		hr := ComputeHitReaction(prof, HitParamsInput{
			ReactionClass:  args.Hit.ReactionClass,
			ForceZeroMove:  args.Hit.ForceZeroMove,
			HitStopRaw:     args.Hit.HitStopRaw,
			HitRecovery:    args.Hit.HitRecovery,
			ExplicitDelay:  args.Hit.ExplicitDelay,
			ReactionMarker: args.Hit.ReactionMarker,
			Mode:           args.Hit.Mode,
		})
		res.Speed, res.DelayMs, res.Accel, res.Branch, res.Warnings = hr.Speed, hr.DelayMs, hr.Accel, hr.Branch, hr.Warnings
		res.DecayEnabled = hr.DecayEnabled
	case "move":
		if args.Move == nil {
			res.Error = "move 入参缺失"
			break
		}
		res.Vx, res.Vy = ComputeMoveVelocity(prof, args.Move.Dx, args.Move.Dy, args.Move.Mode, args.Move.Rate0, args.Move.Rate1, args.Move.AttrScale)
	case "bounce":
		res.Bounce = BounceHorizontal(args.Vx, prof.Hit.BounceFactor)
	case "rate":
		var slots map[int][]float64
		if args.Slots != nil {
			slots = map[int][]float64{}
			for k, v := range args.Slots {
				axis := 0
				if k == "1" {
					axis = 1
				}
				slots[axis] = v
			}
		}
		res.Rate = GetMoveSpeedRate(slots, 0)
	case "attr":
		res.AttrScale = MoveAttrScale(args.Vx, prof.Movement.SpeedRateScale)
	case "invuln":
		mode := args.Mode
		if mode == "" {
			mode = "pve"
		}
		res.InvulnTicks = StandUpInvincibleTicks(prof, mode)
	default:
		res.Error = "未知 kind: " + args.Kind
	}
	b, _ := json.Marshal(res)
	return string(b)
}
