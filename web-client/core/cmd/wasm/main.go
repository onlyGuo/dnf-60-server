//go:build js && wasm

package main

import (
	"bytes"
	"compress/zlib"
	"crypto/aes"
	"encoding/json"
	"io"
	"strings"
	"syscall/js"

	"dnf-web-core/sim"
)

var world *sim.World

var crcBasis = [8]uint32{
	0x7F11230A, 0x65536447, 0x51D7EADD, 0x38DEF7E9,
	0x71BDEFD2, 0x780AFDF7, 0x6B64D9BD, 0x4DB89129,
}
var crcTable [256]uint32

func init() {
	for i := 0; i < 256; i++ {
		var r uint32
		for b := 0; b < 8; b++ {
			if (i & (1 << b)) != 0 {
				r ^= crcBasis[b]
			}
		}
		crcTable[i] = r
	}
}

func jsToBytes(v js.Value) []byte {
	n := v.Get("length").Int()
	out := make([]byte, n)
	js.CopyBytesToGo(out, v)
	return out
}

func bytesToJS(b []byte) js.Value {
	arr := js.Global().Get("Uint8Array").New(len(b))
	js.CopyBytesToJS(arr, b)
	return arr
}

func aesECB(encrypt bool, src, key []byte) ([]byte, error) {
	if len(key) < 16 {
		return nil, io.ErrShortBuffer
	}
	block, err := aes.NewCipher(key[:16])
	if err != nil {
		return nil, err
	}
	n := len(src)
	if encrypt {
		if n == 0 {
			n = 16
		} else {
			n = ((n + 15) / 16) * 16
		}
		padded := make([]byte, n)
		copy(padded, src)
		out := make([]byte, n)
		for i := 0; i < n; i += 16 {
			block.Encrypt(out[i:i+16], padded[i:i+16])
		}
		return out, nil
	}
	if n == 0 || n%16 != 0 {
		return src, nil
	}
	out := make([]byte, n)
	for i := 0; i < n; i += 16 {
		block.Decrypt(out[i:i+16], src[i:i+16])
	}
	return out, nil
}

type goldenLine struct {
	Input    uint32       `json:"input"`
	Snapshot sim.Snapshot `json:"snapshot"`
}

func main() {
	api := js.Global().Get("Object").New()

	api.Set("init", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 1 {
			return js.ValueOf(map[string]any{"ok": false, "error": "missing core.json"})
		}
		data, err := sim.ParseCoreData([]byte(args[0].String()))
		if err != nil {
			return js.ValueOf(map[string]any{"ok": false, "error": err.Error()})
		}
		world = sim.NewWorld(data)
		return js.ValueOf(map[string]any{"ok": true, "tickHz": data.TickHz})
	}))

	api.Set("reset", js.FuncOf(func(this js.Value, args []js.Value) any {
		if world != nil {
			world.Reset()
		}
		return js.Undefined()
	}))

	api.Set("step", js.FuncOf(func(this js.Value, args []js.Value) any {
		if world == nil {
			return ""
		}
		var mask uint32
		if len(args) > 0 {
			mask = uint32(args[0].Int())
		}
		snap := world.Step(mask)
		b, _ := json.Marshal(snap)
		return string(b)
	}))

	api.Set("snapshot", js.FuncOf(func(this js.Value, args []js.Value) any {
		if world == nil {
			return ""
		}
		b, _ := json.Marshal(world.Snapshot())
		return string(b)
	}))

	api.Set("replayGolden", js.FuncOf(func(this js.Value, args []js.Value) any {
		if world == nil || len(args) < 1 {
			return js.ValueOf(map[string]any{"ok": false, "error": "not initialized"})
		}
		world.Reset()
		lines := strings.Split(args[0].String(), "\n")
		n := 0
		for _, ln := range lines {
			ln = strings.TrimSpace(ln)
			if ln == "" {
				continue
			}
			var gf goldenLine
			if err := json.Unmarshal([]byte(ln), &gf); err != nil {
				return js.ValueOf(map[string]any{"ok": false, "error": err.Error()})
			}
			got := world.Step(gf.Input)
			n++
			wb, _ := json.Marshal(gf.Snapshot)
			gb, _ := json.Marshal(got)
			if string(wb) != string(gb) {
				return js.ValueOf(map[string]any{
					"ok":    false,
					"frame": n,
					"want":  string(wb),
					"got":   string(gb),
				})
			}
		}
		return js.ValueOf(map[string]any{"ok": true, "frames": n})
	}))

	api.Set("aesEncrypt", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 2 {
			return js.Null()
		}
		out, err := aesECB(true, jsToBytes(args[0]), jsToBytes(args[1]))
		if err != nil {
			return js.Null()
		}
		return bytesToJS(out)
	}))

	api.Set("aesDecrypt", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 2 {
			return js.Null()
		}
		out, err := aesECB(false, jsToBytes(args[0]), jsToBytes(args[1]))
		if err != nil {
			return js.Null()
		}
		return bytesToJS(out)
	}))

	api.Set("zlibDecompress", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 1 {
			return js.Null()
		}
		r, err := zlib.NewReader(bytes.NewReader(jsToBytes(args[0])))
		if err != nil {
			return js.Null()
		}
		defer r.Close()
		out, err := io.ReadAll(r)
		if err != nil {
			return js.Null()
		}
		return bytesToJS(out)
	}))

	api.Set("obfuscate", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 1 {
			return js.Null()
		}
		b := jsToBytes(args[0])
		for i := range b {
			x := b[i] ^ 0xB5
			b[i] = (x << 2) | (x >> 6)
		}
		return bytesToJS(b)
	}))

	api.Set("deobfuscate", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 1 {
			return js.Null()
		}
		b := jsToBytes(args[0])
		for i := range b {
			x := b[i]
			b[i] = ((x >> 2) | (x << 6)) ^ 0xB5
		}
		return bytesToJS(b)
	}))

	api.Set("checksum", js.FuncOf(func(this js.Value, args []js.Value) any {
		if len(args) < 1 {
			return 0
		}
		b := jsToBytes(args[0])
		if len(b) == 0 {
			return 0
		}
		crc := uint32(0xFFFFFFFF)
		for _, v := range b {
			crc = (crc >> 8) ^ crcTable[(byte(crc)^v)&0xFF]
		}
		return ^crc
	}))

	js.Global().Set("DnfCore", api)
	// Keep Go Wasm runtime alive for callbacks
	select {}
}
