package sim

import "encoding/json"

// CoreData mirrors packs/core.json extracted from real DNF 2011 CN A12 Script.pvf.
type CoreData struct {
	Schema   int        `json:"schema"`
	Source   string     `json:"source"`
	TickHz   int        `json:"tickHz"`
	TickMs   float64    `json:"tickMs"`
	Swordman CharData   `json:"swordman"`
	Goblin   GoblinData `json:"goblin"`
}

type CharData struct {
	Physics    PhysicsStats          `json:"physics"`
	Attacks    map[string]AttackInfo `json:"attacks"`
	Animations map[string]AniData    `json:"animations"`
}

type GoblinData struct {
	HpMax       int                `json:"hpMax"`
	Width       int                `json:"width"`
	Depth       int                `json:"depth"`
	Weight      float64            `json:"weight"`
	HitRecovery float64            `json:"hitRecovery"`
	Animations  map[string]AniData `json:"animations"`
}

type PhysicsStats struct {
	Width       int     `json:"width"`
	Depth       int     `json:"depth"`
	HpMax       float64 `json:"hpMax"`
	MpMax       float64 `json:"mpMax"`
	MoveSpeed   float64 `json:"moveSpeed"`
	AttackSpeed float64 `json:"attackSpeed"`
	CastSpeed   float64 `json:"castSpeed"`
	HitRecovery float64 `json:"hitRecovery"`
	JumpPower   float64 `json:"jumpPower"`
	JumpSpeed   float64 `json:"jumpSpeed"`
	Weight      float64 `json:"weight"`
}

type AttackInfo struct {
	DamageBonus int     `json:"damageBonus"`
	AttackType  string  `json:"attackType"`
	Reaction    string  `json:"reaction"`
	PushAside   float64 `json:"pushAside"`
	LiftUp      float64 `json:"liftUp"`
	Direction   string  `json:"direction"`
	HitStop     int     `json:"hitStop"`
}

type Box3D struct {
	X int `json:"x"`
	Y int `json:"y"`
	Z int `json:"z"`
	W int `json:"w"`
	H int `json:"h"`
	D int `json:"d"`
}

type AniFrame struct {
	ImageIndex  int     `json:"image_index"`
	SpriteIndex int     `json:"sprite_index"`
	PosX        int     `json:"pos_x"`
	PosY        int     `json:"pos_y"`
	DelayMs     int     `json:"delay_ms"`
	DamageBoxes []Box3D `json:"damage_boxes"`
	AttackBoxes []Box3D `json:"attack_boxes"`
	ScaleX      float64 `json:"scale_x"`
	ScaleY      float64 `json:"scale_y"`
	Alpha       int     `json:"alpha"`
	Rotation    float64 `json:"rotation"`
	Additive    bool    `json:"additive"`
	FlipH       bool    `json:"flip_h"`
	FlipV       bool    `json:"flip_v"`
}

type AniData struct {
	Name   string     `json:"name"`
	Images []string   `json:"images"`
	Loop   bool       `json:"loop"`
	Shadow bool       `json:"shadow"`
	Frames []AniFrame `json:"frames"`
}

func ParseCoreData(raw []byte) (*CoreData, error) {
	var d CoreData
	if err := json.Unmarshal(raw, &d); err != nil {
		return nil, err
	}
	if d.TickHz <= 0 {
		d.TickHz = 60
	}
	if d.TickMs <= 0 {
		d.TickMs = 1000.0 / float64(d.TickHz)
	}
	return &d, nil
}
