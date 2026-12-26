// High-performance WebGL2 Sprite Batching Renderer (zero Canvas 2D rendering).
// Logical resolution: 960x480 = 640x480 Main Game Viewport + 320x480 Docked Right Chat Panel.
// Supports:
//  - Dynamic 2048x2048 RGBA8 texture atlases (gl.texSubImage2D) + dedicated large textures
//  - Up to 4,096 quads per draw batch with dynamic VBO streaming
//  - Normal Alpha & LinearDodge (Additive) blend modes
//  - Hardware scissor clipping (gl.scissor) in logical coordinates
//  - Arbitrary rotation, scale (including negative scale flip), H/V flip, and RGBA vertex tinting

export const enum BlendMode {
  Normal = 0,
  Additive = 1,
}

const MAX_QUADS = 4096
const FLOATS_PER_VERT = 8 // x, y, u, v, r, g, b, a
const VERTS_PER_QUAD = 4
const INDICES_PER_QUAD = 6

const VS_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in vec4 a_color;
uniform vec2 u_resolution;
out vec2 v_uv;
out vec4 v_color;
void main() {
  vec2 zeroToOne = a_pos / u_resolution;
  vec2 clip = zeroToOne * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_uv;
  v_color = a_color;
}
`

const FS_SRC = `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec4 v_color;
uniform sampler2D u_tex;
out vec4 outColor;
void main() {
  vec4 c = texture(u_tex, v_uv) * v_color;
  if (c.a < 0.004) discard;
  outColor = c;
}
`

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(sh)}`)
  }
  return sh
}

export interface GpuTexture {
  tex: WebGLTexture
  width: number
  height: number
}

export class GL2SpriteRenderer {
  public gl: WebGL2RenderingContext
  private prog: WebGLProgram
  private vao: WebGLVertexArrayObject
  private vbo: WebGLBuffer
  private resLoc: WebGLUniformLocation
  private texLoc: WebGLUniformLocation
  public whiteTex: GpuTexture
  public shadowTex: GpuTexture

  private verts = new Float32Array(MAX_QUADS * VERTS_PER_QUAD * FLOATS_PER_VERT)
  private quadCount = 0
  private currentTex: WebGLTexture | null = null
  private currentBlend: BlendMode = BlendMode.Normal

  public logicalW = 960
  public logicalH = 480
  public drawCalls = 0
  public spriteCount = 0

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('WebGL2 is required but unavailable in this browser')
    this.gl = gl

    const vs = compileShader(gl, gl.VERTEX_SHADER, VS_SRC)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS_SRC)
    const prog = gl.createProgram()!
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link failed: ${gl.getProgramInfoLog(prog)}`)
    }
    this.prog = prog
    this.resLoc = gl.getUniformLocation(prog, 'u_resolution')!
    this.texLoc = gl.getUniformLocation(prog, 'u_tex')!

    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)

    this.vbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.bufferData(gl.ARRAY_BUFFER, this.verts.byteLength, gl.DYNAMIC_DRAW)

    const ibo = gl.createBuffer()!
    const indices = new Uint16Array(MAX_QUADS * INDICES_PER_QUAD)
    for (let i = 0; i < MAX_QUADS; i++) {
      const v = i * 4
      const idx = i * 6
      indices[idx] = v
      indices[idx + 1] = v + 1
      indices[idx + 2] = v + 2
      indices[idx + 3] = v + 2
      indices[idx + 4] = v + 3
      indices[idx + 5] = v
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)

    const stride = FLOATS_PER_VERT * 4
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16)
    gl.bindVertexArray(null)

    this.whiteTex = this.createTextureFromRgba(1, 1, new Uint8Array([255, 255, 255, 255]))

    // Soft radial ellipse shadow texture (32x16) for actors & NPCs
    const sw = 32
    const sh = 16
    const sdata = new Uint8Array(sw * sh * 4)
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const nx = (x + 0.5) / (sw * 0.5) - 1
        const ny = (y + 0.5) / (sh * 0.5) - 1
        const d2 = nx * nx + ny * ny
        const a = d2 >= 1 ? 0 : Math.round((1 - d2) * 145)
        const o = (y * sw + x) * 4
        sdata[o] = 0
        sdata[o + 1] = 0
        sdata[o + 2] = 0
        sdata[o + 3] = a
      }
    }
    this.shadowTex = this.createTextureFromRgba(sw, sh, sdata)

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  }

  createEmptyAtlasTexture(w: number, h: number, linear = false): GpuTexture {
    const gl = this.gl
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const filter = linear ? gl.LINEAR : gl.NEAREST
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return { tex, width: w, height: h }
  }

  uploadSubTexture(gpu: GpuTexture, x: number, y: number, w: number, h: number, rgba: Uint8Array): void {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, gpu.tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
    // Restore active bound texture if a batch was open
    if (this.currentTex) gl.bindTexture(gl.TEXTURE_2D, this.currentTex)
  }

  createTextureFromRgba(w: number, h: number, rgba: Uint8Array, linear = false): GpuTexture {
    const gl = this.gl
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
    const filter = linear ? gl.LINEAR : gl.NEAREST
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (this.currentTex) gl.bindTexture(gl.TEXTURE_2D, this.currentTex)
    return { tex, width: w, height: h }
  }

  begin(clearR = 0.03, clearG = 0.04, clearB = 0.07): void {
    const gl = this.gl
    gl.disable(gl.SCISSOR_TEST)
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height)
    gl.clearColor(clearR, clearG, clearB, 1.0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(this.prog)
    gl.uniform2f(this.resLoc, this.logicalW, this.logicalH)
    gl.uniform1i(this.texLoc, 0)
    gl.bindVertexArray(this.vao)
    this.quadCount = 0
    this.currentTex = null
    this.currentBlend = BlendMode.Normal
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    this.drawCalls = 0
    this.spriteCount = 0
  }

  /** Hardware scissor clipping in logical 960x480 coordinates. */
  setScissor(lx: number, ly: number, lw: number, lh: number): void {
    this.flush()
    const gl = this.gl
    const sx = gl.canvas.width / this.logicalW
    const sy = gl.canvas.height / this.logicalH
    const px = Math.round(lx * sx)
    const pw = Math.max(0, Math.round(lw * sx))
    const ph = Math.max(0, Math.round(lh * sy))
    const py = Math.round(gl.canvas.height - (ly + lh) * sy)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(px, py, pw, ph)
  }

  clearScissor(): void {
    this.flush()
    this.gl.disable(this.gl.SCISSOR_TEST)
  }

  private ensureState(tex: WebGLTexture, blend: BlendMode): void {
    if (this.quadCount >= MAX_QUADS || (this.currentTex && this.currentTex !== tex) || this.currentBlend !== blend) {
      this.flush()
    }
    if (this.currentBlend !== blend) {
      const gl = this.gl
      if (blend === BlendMode.Additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      this.currentBlend = blend
    }
    this.currentTex = tex
  }

  drawSprite(
    gpu: GpuTexture,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    flipX = false,
    r = 1,
    g = 1,
    b = 1,
    a = 1,
    blend: BlendMode = BlendMode.Normal,
    flipY = false,
  ): void {
    if (sw <= 0 || sh <= 0 || dw === 0 || dh === 0 || a <= 0.002) return
    this.ensureState(gpu.tex, blend)
    const x0 = Math.round(dx)
    const y0 = Math.round(dy)
    const x1 = x0 + Math.round(dw)
    const y1 = y0 + Math.round(dh)
    let u0 = sx / gpu.width
    let u1 = (sx + sw) / gpu.width
    let v0 = sy / gpu.height
    let v1 = (sy + sh) / gpu.height
    if (flipX) { const t = u0; u0 = u1; u1 = t }
    if (flipY) { const t = v0; v0 = v1; v1 = t }

    const o = this.quadCount * VERTS_PER_QUAD * FLOATS_PER_VERT
    const v = this.verts
    v[o] = x0; v[o + 1] = y0; v[o + 2] = u0; v[o + 3] = v0; v[o + 4] = r; v[o + 5] = g; v[o + 6] = b; v[o + 7] = a
    v[o + 8] = x1; v[o + 9] = y0; v[o + 10] = u1; v[o + 11] = v0; v[o + 12] = r; v[o + 13] = g; v[o + 14] = b; v[o + 15] = a
    v[o + 16] = x1; v[o + 17] = y1; v[o + 18] = u1; v[o + 19] = v1; v[o + 20] = r; v[o + 21] = g; v[o + 22] = b; v[o + 23] = a
    v[o + 24] = x0; v[o + 25] = y1; v[o + 26] = u0; v[o + 27] = v1; v[o + 28] = r; v[o + 29] = g; v[o + 30] = b; v[o + 31] = a
    this.quadCount++
    this.spriteCount++
  }

  /** Rotated / scaled sprite around pivot (px, py) for .ani [IMAGE ROTATE] & [IMAGE RATE]. */
  drawSpriteRotated(
    gpu: GpuTexture,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    pivotX: number,
    pivotY: number,
    offsetX: number,
    offsetY: number,
    scaleX: number,
    scaleY: number,
    rad: number,
    flipX: boolean,
    flipY: boolean,
    r: number,
    g: number,
    b: number,
    a: number,
    blend: BlendMode,
  ): void {
    if (sw <= 0 || sh <= 0 || a <= 0.002) return
    this.ensureState(gpu.tex, blend)
    let u0 = sx / gpu.width
    let u1 = (sx + sw) / gpu.width
    let v0 = sy / gpu.height
    let v1 = (sy + sh) / gpu.height
    if (flipX) { const t = u0; u0 = u1; u1 = t }
    if (flipY) { const t = v0; v0 = v1; v1 = t }

    const lx0 = offsetX * scaleX
    const ly0 = offsetY * scaleY
    const lx1 = (offsetX + sw) * scaleX
    const ly1 = (offsetY + sh) * scaleY
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)

    const tx = (lx: number, ly: number) => pivotX + lx * cos - ly * sin
    const ty = (lx: number, ly: number) => pivotY + lx * sin + ly * cos

    const o = this.quadCount * VERTS_PER_QUAD * FLOATS_PER_VERT
    const v = this.verts
    v[o] = tx(lx0, ly0); v[o + 1] = ty(lx0, ly0); v[o + 2] = u0; v[o + 3] = v0; v[o + 4] = r; v[o + 5] = g; v[o + 6] = b; v[o + 7] = a
    v[o + 8] = tx(lx1, ly0); v[o + 9] = ty(lx1, ly0); v[o + 10] = u1; v[o + 11] = v0; v[o + 12] = r; v[o + 13] = g; v[o + 14] = b; v[o + 15] = a
    v[o + 16] = tx(lx1, ly1); v[o + 17] = ty(lx1, ly1); v[o + 18] = u1; v[o + 19] = v1; v[o + 20] = r; v[o + 21] = g; v[o + 22] = b; v[o + 23] = a
    v[o + 24] = tx(lx0, ly1); v[o + 25] = ty(lx0, ly1); v[o + 26] = u0; v[o + 27] = v1; v[o + 28] = r; v[o + 29] = g; v[o + 30] = b; v[o + 31] = a
    this.quadCount++
    this.spriteCount++
  }

  drawShadow(cx: number, cy: number, rx = 28, ry = 10, alpha = 0.7): void {
    this.drawSprite(this.shadowTex, 0, 0, 32, 16, cx - rx, cy - ry, rx * 2, ry * 2, false, 1, 1, 1, alpha)
  }

  drawRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number, blend: BlendMode = BlendMode.Normal): void {
    this.drawSprite(this.whiteTex, 0, 0, 1, 1, x, y, w, h, false, r, g, b, a, blend)
  }

  drawOutline(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number, t = 1): void {
    this.drawRect(x, y, w, t, r, g, b, a)
    this.drawRect(x, y + h - t, w, t, r, g, b, a)
    this.drawRect(x, y, t, h, r, g, b, a)
    this.drawRect(x + w - t, y, t, h, r, g, b, a)
  }

  flush(): void {
    if (this.quadCount === 0 || !this.currentTex) return
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.currentTex)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts.subarray(0, this.quadCount * VERTS_PER_QUAD * FLOATS_PER_VERT))
    gl.drawElements(gl.TRIANGLES, this.quadCount * INDICES_PER_QUAD, gl.UNSIGNED_SHORT, 0)
    this.drawCalls++
    this.quadCount = 0
  }

  end(): void {
    this.flush()
    this.gl.disable(this.gl.SCISSOR_TEST)
    this.gl.bindVertexArray(null)
  }
}
