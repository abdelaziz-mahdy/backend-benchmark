// Command summary reads vegeta attack results (gob) from stdin as they stream
// in and prints one JSON summary of the step: request and status counts,
// exact latency percentiles, and bytes on the wire. With -body-must-contain,
// a 2xx reply whose body lacks that text counts as an RPC failure (FOAM
// answers errors with HTTP 200 and an RPCErrorMessage).
//
// Bytes are counted as on the wire, as k6 counted them: vegeta records body
// lengths only, so each reply adds its status line and headers, and each
// request adds -request-head-bytes, its request line and headers, which the
// runner knows from the request list. Chunked framing is not counted.
package main

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	vegeta "github.com/tsenart/vegeta/v12/lib"
)

type summary struct {
	Requests  int                `json:"requests"`
	Success   int                `json:"success"`
	RPCFailed int                `json:"rpc_failed"`
	Codes     map[string]int     `json:"status_codes"`
	Errors    map[string]int     `json:"errors"`
	LatencyMs map[string]float64 `json:"latency_ms"`
	BytesIn   float64            `json:"bytes_in"`
	BytesOut  float64            `json:"bytes_out"`
	SpanS     float64            `json:"span_s"`
	// One entry per second of the step, by send time: how many requests,
	// how many succeeded and their p99, so a stall can be told from a
	// rate the app could not keep up with.
	PerSecond []second `json:"per_second"`
}

type second struct {
	S     int     `json:"s"`
	N     int     `json:"n"`
	OK    int     `json:"ok"`
	P99Ms float64 `json:"p99_ms"`
}

// p99 of lat (sorted in place), in ms.
func p99(lat []time.Duration) float64 {
	if len(lat) == 0 {
		return 0
	}
	slices.Sort(lat)
	return ms(lat[max(0, int(math.Ceil(0.99*float64(len(lat))))-1)])
}

func ms(d time.Duration) float64 { return float64(d) / float64(time.Millisecond) }

// replyHead is the length of an HTTP/1.1 status line and header block.
func replyHead(code uint16, h http.Header) int {
	n := len("HTTP/1.1 000 ") + len(http.StatusText(int(code))) + len("\r\n") + len("\r\n")
	for k, vs := range h {
		for _, v := range vs {
			n += len(k) + len(": ") + len(v) + len("\r\n")
		}
	}
	return n
}

// plainBody is the reply body as the app meant it. A request that names
// Accept-Encoding itself gets the compressed bytes from Go's client, so a
// gzip reply is unpacked before the -body-must-contain check.
func plainBody(r vegeta.Result) []byte {
	if !strings.EqualFold(r.Headers.Get("Content-Encoding"), "gzip") {
		return r.Body
	}
	zr, err := gzip.NewReader(bytes.NewReader(r.Body))
	if err != nil {
		return r.Body
	}
	out, err := io.ReadAll(zr)
	if err != nil {
		return r.Body
	}
	return out
}

func main() {
	must := flag.String("body-must-contain", "", "count 2xx replies without this text as RPC failures")
	reqHead := flag.Float64("request-head-bytes", 0, "request line and headers a request, added to bytes_out")
	flag.Parse()
	needle := []byte(*must)

	s := summary{Codes: map[string]int{}, Errors: map[string]int{}, LatencyMs: map[string]float64{}}
	var lat []time.Duration
	var first, last time.Time
	type sample struct {
		at  time.Time
		lat time.Duration
		ok  bool
	}
	var samples []sample
	dec := vegeta.NewDecoder(os.Stdin)
	for {
		var r vegeta.Result
		if err := dec.Decode(&r); err == io.EOF {
			break
		} else if err != nil {
			fmt.Fprintln(os.Stderr, "decode:", err)
			os.Exit(1)
		}
		s.Requests++
		s.Codes[strconv.Itoa(int(r.Code))]++
		if r.Code >= 200 && r.Code < 400 {
			s.Success++
		}
		if len(needle) > 0 && r.Code >= 200 && r.Code < 300 && !bytes.Contains(plainBody(r), needle) {
			s.RPCFailed++
		}
		if r.Error != "" && len(s.Errors) < 20 {
			s.Errors[r.Error]++
		}
		s.BytesOut += float64(r.BytesOut) + *reqHead
		if r.Code != 0 {
			s.BytesIn += float64(r.BytesIn) + float64(replyHead(r.Code, r.Headers))
		}
		lat = append(lat, r.Latency)
		samples = append(samples, sample{r.Timestamp, r.Latency, r.Code >= 200 && r.Code < 400})
		if first.IsZero() || r.Timestamp.Before(first) {
			first = r.Timestamp
		}
		if end := r.End(); end.After(last) {
			last = end
		}
	}
	if n := len(lat); n > 0 {
		slices.Sort(lat)
		var total time.Duration
		for _, l := range lat {
			total += l
		}
		at := func(q float64) float64 { return ms(lat[max(0, int(math.Ceil(q*float64(n)))-1)]) }
		s.LatencyMs["p50"] = at(0.50)
		s.LatencyMs["p90"] = at(0.90)
		s.LatencyMs["p99"] = at(0.99)
		s.LatencyMs["p999"] = at(0.999)
		s.LatencyMs["max"] = ms(lat[n-1])
		s.LatencyMs["mean"] = ms(total) / float64(n)
		s.SpanS = last.Sub(first).Seconds()
		byS := map[int][]time.Duration{}
		okS := map[int]int{}
		for _, x := range samples {
			i := int(x.at.Sub(first) / time.Second)
			byS[i] = append(byS[i], x.lat)
			if x.ok {
				okS[i]++
			}
		}
		for i := 0; i <= int(last.Sub(first)/time.Second); i++ {
			if l := byS[i]; len(l) > 0 {
				s.PerSecond = append(s.PerSecond, second{S: i, N: len(l), OK: okS[i], P99Ms: p99(l)})
			}
		}
	}
	if err := json.NewEncoder(os.Stdout).Encode(s); err != nil {
		os.Exit(1)
	}
}
