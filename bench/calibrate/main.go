// A server that does nothing but answer, used once per run to measure how
// many requests a second the load tool itself can send on this machine. It
// has to be faster than any backend, and Go's net/http is not (Axum passes
// it), so this one reads a request, looks at its path and writes fixed bytes.
// Linux only, and only for GET requests without a body.
package main

import (
	"bytes"
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
	"syscall"
)

// appReplyBytes is about what an app_mix feed reply weighs, so the load
// tool's ceiling for app_mix counts reading replies that large.
const appReplyBytes = 8192

const reusePort = 15 // SO_REUSEPORT, missing from package syscall

func reply(body string) []byte {
	return fmt.Appendf(nil, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n%s", len(body), body)
}

var (
	small = reply(`{"message":"Hello World"}`)
	// {"data":"xxx...x"}, exactly appReplyBytes long.
	large = reply(`{"data":"` + strings.Repeat("x", appReplyBytes-len(`{"data":""}`)) + `"}`)
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}

// serve is one thread with its own listening socket and connections.
func serve(port int) {
	runtime.LockOSThread()
	l, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM|syscall.SOCK_NONBLOCK, 0)
	check(err)
	check(syscall.SetsockoptInt(l, syscall.SOL_SOCKET, syscall.SO_REUSEADDR, 1))
	check(syscall.SetsockoptInt(l, syscall.SOL_SOCKET, reusePort, 1))
	check(syscall.Bind(l, &syscall.SockaddrInet4{Port: port}))
	check(syscall.Listen(l, 4096))
	ep, err := syscall.EpollCreate1(0)
	check(err)
	watch := func(fd int) {
		check(syscall.EpollCtl(ep, syscall.EPOLL_CTL_ADD, fd, &syscall.EpollEvent{Events: syscall.EPOLLIN, Fd: int32(fd)}))
	}
	watch(l)
	events := make([]syscall.EpollEvent, 512)
	buf := make([]byte, 16<<10)
	part := map[int][]byte{} // requests that arrived in pieces, by connection
	for {
		n, err := syscall.EpollWait(ep, events, -1)
		if err == syscall.EINTR {
			continue
		}
		check(err)
		for _, ev := range events[:n] {
			fd := int(ev.Fd)
			if fd == l {
				if c, _, err := syscall.Accept4(l, syscall.SOCK_NONBLOCK); err == nil {
					syscall.SetsockoptInt(c, syscall.IPPROTO_TCP, syscall.TCP_NODELAY, 1)
					watch(c)
				}
				continue
			}
			n, err := syscall.Read(fd, buf)
			if err == syscall.EAGAIN || err == syscall.EINTR {
				continue
			}
			if n <= 0 {
				delete(part, fd)
				syscall.Close(fd)
				continue
			}
			req := buf[:n]
			if p := part[fd]; len(p) > 0 {
				req = append(p, req...)
			}
			if !bytes.HasSuffix(req, []byte("\r\n\r\n")) {
				part[fd] = bytes.Clone(req)
				continue
			}
			delete(part, fd)
			answer := small
			if bytes.HasPrefix(req, []byte("GET /app_reply/")) {
				answer = large
			}
			// One reply a connection at a time always fits the send buffer.
			if n, err := syscall.Write(fd, answer); err != nil || n < len(answer) {
				syscall.Close(fd)
			}
		}
	}
}

func main() {
	port := 8000
	if p := os.Getenv("PORT"); p != "" {
		var err error
		port, err = strconv.Atoi(p)
		check(err)
	}
	threads := runtime.NumCPU() // the cores this container may use
	runtime.GOMAXPROCS(threads + 1)
	for range threads - 1 {
		go serve(port)
	}
	serve(port)
}
