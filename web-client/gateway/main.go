// Lightweight WebSocket <-> TCP gateway with TCP_NODELAY for DNF web client.
// Zero external dependencies (RFC 6455 binary frame proxy built on Go stdlib).
//
// Usage:
//   gateway.exe -listen :8090 -target 192.168.1.25 -allow-ports 7000-7004,7101,7200,10001,10002
package main

import (
	"bufio"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

func parseAllowedPorts(spec string) map[int]bool {
	m := map[int]bool{}
	for _, part := range strings.Split(spec, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if lo, hi, ok := strings.Cut(part, "-"); ok {
			a, err1 := strconv.Atoi(strings.TrimSpace(lo))
			b, err2 := strconv.Atoi(strings.TrimSpace(hi))
			if err1 == nil && err2 == nil {
				for p := a; p <= b; p++ {
					m[p] = true
				}
			}
		} else if p, err := strconv.Atoi(part); err == nil {
			m[p] = true
		}
	}
	return m
}

func acceptKey(clientKey string) string {
	h := sha1.New()
	h.Write([]byte(clientKey + wsGUID))
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}

func writeWSFrame(w io.Writer, mu *sync.Mutex, opcode byte, payload []byte) error {
	var hdr [10]byte
	hdr[0] = 0x80 | opcode
	n := len(payload)
	hl := 2
	switch {
	case n < 126:
		hdr[1] = byte(n)
	case n <= 65535:
		hdr[1] = 126
		binary.BigEndian.PutUint16(hdr[2:4], uint16(n))
		hl = 4
	default:
		hdr[1] = 127
		binary.BigEndian.PutUint64(hdr[2:10], uint64(n))
		hl = 10
	}
	mu.Lock()
	defer mu.Unlock()
	if _, err := w.Write(hdr[:hl]); err != nil {
		return err
	}
	if n > 0 {
		_, err := w.Write(payload)
		return err
	}
	return nil
}

func readWSFrame(r *bufio.Reader) (opcode byte, payload []byte, err error) {
	var b [2]byte
	if _, err = io.ReadFull(r, b[:]); err != nil {
		return 0, nil, err
	}
	opcode = b[0] & 0x0F
	masked := (b[1] & 0x80) != 0
	length := uint64(b[1] & 0x7F)
	switch length {
	case 126:
		var ext [2]byte
		if _, err = io.ReadFull(r, ext[:]); err != nil {
			return 0, nil, err
		}
		length = uint64(binary.BigEndian.Uint16(ext[:]))
	case 127:
		var ext [8]byte
		if _, err = io.ReadFull(r, ext[:]); err != nil {
			return 0, nil, err
		}
		length = binary.BigEndian.Uint64(ext[:])
	}
	if length > 4*1024*1024 {
		return 0, nil, errors.New("frame too large")
	}
	var mask [4]byte
	if masked {
		if _, err = io.ReadFull(r, mask[:]); err != nil {
			return 0, nil, err
		}
	}
	payload = make([]byte, length)
	if length > 0 {
		if _, err = io.ReadFull(r, payload); err != nil {
			return 0, nil, err
		}
		if masked {
			for i := range payload {
				payload[i] ^= mask[i&3]
			}
		}
	}
	return opcode, payload, nil
}

func main() {
	listen := flag.String("listen", ":8090", "HTTP/WebSocket listen address")
	targetHost := flag.String("target", "192.168.1.25", "Upstream DNF server host")
	allowSpec := flag.String("allow-ports", "7000-7004,7101,7200,10001,10002", "Allowed upstream TCP ports")
	staticDir := flag.String("static", "", "Optional directory to serve built web client")
	flag.Parse()

	allowed := parseAllowedPorts(*allowSpec)
	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"ok":true,"target":"%s"}`, *targetHost)
	})

	proxy := func(w http.ResponseWriter, r *http.Request, port int) {
		if !allowed[port] {
			http.Error(w, "port not allowed", http.StatusForbidden)
			return
		}
		if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			http.Error(w, "websocket upgrade required", http.StatusUpgradeRequired)
			return
		}
		key := r.Header.Get("Sec-WebSocket-Key")
		if key == "" {
			http.Error(w, "missing Sec-WebSocket-Key", http.StatusBadRequest)
			return
		}

		upstreamAddr := net.JoinHostPort(*targetHost, strconv.Itoa(port))
		tcpRaw, err := net.DialTimeout("tcp", upstreamAddr, 5*time.Second)
		if err != nil {
			http.Error(w, "upstream connect failed: "+err.Error(), http.StatusBadGateway)
			return
		}
		if tc, ok := tcpRaw.(*net.TCPConn); ok {
			_ = tc.SetNoDelay(true) // TCP_NODELAY mandatory for game responsiveness
		}

		hj, ok := w.(http.Hijacker)
		if !ok {
			_ = tcpRaw.Close()
			http.Error(w, "hijack unsupported", http.StatusInternalServerError)
			return
		}
		clientConn, brw, err := hj.Hijack()
		if err != nil {
			_ = tcpRaw.Close()
			return
		}
		if tc, ok := clientConn.(*net.TCPConn); ok {
			_ = tc.SetNoDelay(true)
		}

		resp := "HTTP/1.1 101 Switching Protocols\r\n" +
			"Upgrade: websocket\r\n" +
			"Connection: Upgrade\r\n" +
			"Sec-WebSocket-Accept: " + acceptKey(key) + "\r\n\r\n"
		if _, err := clientConn.Write([]byte(resp)); err != nil {
			_ = clientConn.Close()
			_ = tcpRaw.Close()
			return
		}

		var wmu sync.Mutex
		done := make(chan struct{}, 2)
		log.Printf("[ws->tcp] %s -> %s (TCP_NODELAY=on)", r.RemoteAddr, upstreamAddr)

		// TCP -> WebSocket binary frames
		go func() {
			defer func() { done <- struct{}{} }()
			buf := make([]byte, 32*1024)
			for {
				n, err := tcpRaw.Read(buf)
				if n > 0 {
					if werr := writeWSFrame(clientConn, &wmu, 0x2, buf[:n]); werr != nil {
						return
					}
				}
				if err != nil {
					return
				}
			}
		}()

		// WebSocket -> TCP
		go func() {
			defer func() { done <- struct{}{} }()
			for {
				op, payload, err := readWSFrame(brw.Reader)
				if err != nil {
					return
				}
				switch op {
				case 0x2, 0x1: // binary / text pass-through
					if len(payload) > 0 {
						if _, werr := tcpRaw.Write(payload); werr != nil {
							return
						}
					}
				case 0x9: // ping -> pong
					if werr := writeWSFrame(clientConn, &wmu, 0xA, payload); werr != nil {
						return
					}
				case 0x8: // close
					_ = writeWSFrame(clientConn, &wmu, 0x8, nil)
					return
				}
			}
		}()

		<-done
		_ = clientConn.Close()
		_ = tcpRaw.Close()
		<-done
	}

	mux.HandleFunc("/ws/bridge", func(w http.ResponseWriter, r *http.Request) {
		p := 7001
		if qs := r.URL.Query().Get("port"); qs != "" {
			if v, err := strconv.Atoi(qs); err == nil {
				p = v
			}
		}
		proxy(w, r, p)
	})

	mux.HandleFunc("/ws/channel/", func(w http.ResponseWriter, r *http.Request) {
		s := strings.TrimPrefix(r.URL.Path, "/ws/channel/")
		p, err := strconv.Atoi(s)
		if err != nil {
			http.Error(w, "invalid port", http.StatusBadRequest)
			return
		}
		proxy(w, r, p)
	})

	if *staticDir != "" {
		mux.Handle("/", http.FileServer(http.Dir(*staticDir)))
	}

	log.Printf("DNF Web Gateway listening on %s -> TCP %s (TCP_NODELAY enabled)", *listen, *targetHost)
	log.Fatal(http.ListenAndServe(*listen, mux))
}
