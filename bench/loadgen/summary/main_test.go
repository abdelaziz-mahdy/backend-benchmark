package main

import (
	"bytes"
	"compress/gzip"
	"net/http"
	"testing"
	"time"

	vegeta "github.com/tsenart/vegeta/v12/lib"
)

func TestPlainBodyUnpacksGzip(t *testing.T) {
	var b bytes.Buffer
	zw := gzip.NewWriter(&b)
	zw.Write([]byte(`{"class":"foam.box.RPCReturnMessage"}`))
	zw.Close()
	r := vegeta.Result{Body: b.Bytes(), Headers: http.Header{"Content-Encoding": {"gzip"}}}
	if !bytes.Contains(plainBody(r), []byte(`"foam.box.RPCReturnMessage"`)) {
		t.Fatal("gzip reply body was not unpacked")
	}
}

func TestPlainBodyKeepsIdentity(t *testing.T) {
	r := vegeta.Result{Body: []byte("plain")}
	if string(plainBody(r)) != "plain" {
		t.Fatal("identity body changed")
	}
}

func TestP99(t *testing.T) {
	var lat []time.Duration
	for i := 1; i <= 100; i++ {
		lat = append(lat, time.Duration(101-i)*time.Millisecond)
	}
	if got := p99(lat); got != 99 {
		t.Fatalf("p99 = %v, want 99", got)
	}
	if got := p99(nil); got != 0 {
		t.Fatalf("p99(nil) = %v, want 0", got)
	}
}
