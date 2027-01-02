export interface ManifestFile {
  path: string
  size: number
  sha256: string
}

export interface ManifestPack {
  id: string
  priority: number
  preload: boolean
  files: ManifestFile[]
}

export interface AssetManifest {
  schema: number
  version: string
  source: string
  totalBytes: number
  preloadBytes: number
  packs: ManifestPack[]
}

export interface AtlasFrame {
  x: number
  y: number
  w: number
  h: number
  kx: number
  ky: number
  cw: number
  ch: number
}

export interface AtlasMeta {
  image: string
  width: number
  height: number
  count: number
  frames: Record<string, AtlasFrame>
}

export interface Rect3D {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
}

export interface ActorSnapshot {
  x: number
  xf: number
  yf: number
  zf: number
  vx: number
  vy: number
  vz: number
  facing: number
  state_id: number
  state: string
  sub_state: number
  anim: string
  anim_frame: number
  sprite_idx: number
  pos_x: number
  pos_y: number
  hitstop: number
  hitstun: number
  hp: number
  combo: number
  active_hitbox?: Rect3D
  hurtbox: Rect3D
}

export interface SimEvent {
  kind: 'sfx' | 'hit' | 'fx'
  name: string
  x: number
  y: number
  z: number
  damage?: number
}

export interface SimSnapshot {
  frame: number
  player: ActorSnapshot
  goblin: ActorSnapshot
  events?: SimEvent[]
}

export interface DnfCoreWasm {
  /** 可选 profileJson/lineAJson：按版本注入 dnf/version-profile/1 档案的 engine 段与线 A 补充校准项；
   *  不传使用嵌入 ch12；engine=null（pvf-only）返回 ok:false + mode=pvf-only（不套用 A12 常量）。 */
  init(coreJson: string, profileJson?: string, lineAJson?: string): { ok: boolean; tickHz?: number; mode?: string; profileId?: string; warnings?: string[]; error?: string }
  /** 线 A 物理公式探针（跨内核一致性对拍用；单测专用，不参与运行时物理）。 */
  physicsProbe?(argsJson: string): string
  reset(): void
  step(inputMask: number): string
  snapshot(): string
  replayGolden(jsonl: string): { ok: boolean; frames?: number; frame?: number; want?: string; got?: string; error?: string }
  aesEncrypt(plain: Uint8Array, key: Uint8Array): Uint8Array | null
  aesDecrypt(enc: Uint8Array, key: Uint8Array): Uint8Array | null
  zlibDecompress(data: Uint8Array): Uint8Array | null
  obfuscate(data: Uint8Array): Uint8Array | null
  deobfuscate(data: Uint8Array): Uint8Array | null
  checksum(data: Uint8Array): number
}

declare global {
  interface Window {
    Go: new () => { importObject: WebAssembly.Imports; run(inst: WebAssembly.Instance): Promise<void> }
    DnfCore?: DnfCoreWasm
  }
}

export const INPUT = {
  LEFT: 1 << 0,
  RIGHT: 1 << 1,
  UP: 1 << 2,
  DOWN: 1 << 3,
  JUMP: 1 << 4,
  ATTACK: 1 << 5,
  SKILL1: 1 << 6,
  DASH: 1 << 7,
} as const
