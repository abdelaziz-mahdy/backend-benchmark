// A server that does nothing but answer, used once per run to measure how
// many requests a second the load tool itself can send on this machine. It
// runs on more cores than any backend gets, so the load tool is the limit.
package main

import (
	"net/http"
	"os"
	"strings"
)

// appReplyBytes is about what an app_mix feed reply weighs, so the load
// tool's ceiling for app_mix counts reading replies that large.
const appReplyBytes = 8192

func reply(body []byte) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(body)
	}
}

func main() {
	answer := reply([]byte(`{"message":"Hello World"}`))
	// {"data":"xxx...x"}, exactly appReplyBytes long.
	pad := appReplyBytes - len(`{"data":""}`)
	appReply := reply([]byte(`{"data":"` + strings.Repeat("x", pad) + `"}`))
	http.HandleFunc("/health", answer)
	http.HandleFunc("/no_db_endpoint/", answer)
	http.HandleFunc("/app_reply/", appReply)
	port := os.Getenv("PORT")
	if port == "" {
		port = "8000"
	}
	if err := http.ListenAndServe(":"+port, nil); err != nil {
		panic(err)
	}
}
