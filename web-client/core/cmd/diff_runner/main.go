package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"

	"dnf-web-core/sim"
)

type GoldenFrame struct {
	Input    uint32       `json:"input"`
	Snapshot sim.Snapshot `json:"snapshot"`
}

func main() {
	if len(os.Args) < 3 {
		fmt.Fprintln(os.Stderr, "usage: diff_runner <core.json> <golden_dir>")
		os.Exit(2)
	}
	raw, err := os.ReadFile(os.Args[1])
	if err != nil {
		panic(err)
	}
	data, err := sim.ParseCoreData(raw)
	if err != nil {
		panic(err)
	}
	files, err := filepath.Glob(filepath.Join(os.Args[2], "*.jsonl"))
	if err != nil || len(files) == 0 {
		fmt.Fprintln(os.Stderr, "no golden .jsonl files found")
		os.Exit(1)
	}
	sort.Strings(files)
	allOk := true
	totalFrames := 0
	for _, f := range files {
		w := sim.NewWorld(data)
		fp, err := os.Open(f)
		if err != nil {
			panic(err)
		}
		sc := bufio.NewScanner(fp)
		sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
		n := 0
		ok := true
		for sc.Scan() {
			var gf GoldenFrame
			if err := json.Unmarshal(sc.Bytes(), &gf); err != nil {
				panic(err)
			}
			got := w.Step(gf.Input)
			n++
			jb, _ := json.Marshal(gf.Snapshot)
			gb, _ := json.Marshal(got)
			if string(jb) != string(gb) {
				fmt.Printf("FAIL %s frame=%d\n  want: %s\n  got : %s\n", filepath.Base(f), n, jb, gb)
				ok = false
				allOk = false
				break
			}
		}
		fp.Close()
		totalFrames += n
		if ok {
			fmt.Printf("PASS %s (%d frames, 0 diff)\n", filepath.Base(f), n)
		}
	}
	if !allOk {
		os.Exit(1)
	}
	fmt.Printf("ALL GOLDEN PASSED: %d files, %d frames, 100%% bit-exact\n", len(files), totalFrames)
}
