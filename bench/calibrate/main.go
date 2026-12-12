// A server that does nothing but answer, used once per run to measure how
// many requests a second the load tool itself can send on this machine. It
// runs on more cores than any backend gets, so the load tool is the limit.
package main

import (
	"net/http"
	"os"
)

func main() {
	body := []byte(`{"message":"Hello World"}`)
	answer := func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(body)
	}
	http.HandleFunc("/health", answer)
	http.HandleFunc("/no_db_endpoint/", answer)
	port := os.Getenv("PORT")
	if port == "" {
		port = "8000"
	}
	if err := http.ListenAndServe(":"+port, nil); err != nil {
		panic(err)
	}
}
