// The app_mix routes: a logged-in user's feed, posts and new posts. The
// tables and data come from the benchmark's own init script (app_user, post).
package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/mux"
)

type AppUser struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	Bio  string `json:"bio"`
}

type FeedPost struct {
	ID        int64     `json:"id"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
}

type Feed struct {
	User  AppUser    `json:"user"`
	Posts []FeedPost `json:"posts"`
	Count int        `json:"count"`
}

type Post struct {
	ID        int64     `json:"id"`
	UserID    int       `json:"user_id"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
}

type PostIn struct {
	Title *string `json:"title"`
	Body  *string `json:"body"`
}

type userKey struct{}

func userID(r *http.Request) int { return r.Context().Value(userKey{}).(int) }

func jsonError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// requireUser is the JWT check: an HS256 token signed with JWT_SECRET, not
// expired, whose subject is a user id. Only the app_mix subrouter uses it.
func requireUser(secret []byte) mux.MiddlewareFunc {
	parser := jwt.NewParser(jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired())
	key := func(*jwt.Token) (any, error) { return secret, nil }
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !ok || raw == "" {
				jsonError(w, http.StatusUnauthorized, "missing bearer token")
				return
			}
			var claims jwt.RegisteredClaims
			if _, err := parser.ParseWithClaims(raw, &claims, key); err != nil {
				jsonError(w, http.StatusUnauthorized, "invalid token")
				return
			}
			id, err := strconv.Atoi(claims.Subject)
			if err != nil {
				jsonError(w, http.StatusUnauthorized, "invalid subject")
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey{}, id)))
		})
	}
}

func registerApp(r *mux.Router, db *sql.DB) {
	app := r.NewRoute().Subrouter()
	app.Use(requireUser([]byte(os.Getenv("JWT_SECRET"))))

	app.HandleFunc("/feed/", func(w http.ResponseWriter, r *http.Request) {
		limit := 20
		if q := r.URL.Query(); q.Has("limit") {
			n, err := strconv.Atoi(q.Get("limit"))
			if err != nil || n < 1 || n > 50 {
				jsonError(w, http.StatusBadRequest, "limit must be an integer from 1 to 50")
				return
			}
			limit = n
		}
		var u AppUser
		err := db.QueryRow("SELECT id, name, bio FROM app_user WHERE id = $1", userID(r)).
			Scan(&u.ID, &u.Name, &u.Bio)
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "user not found")
			return
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		rows, err := db.Query(
			"SELECT id, title, body, created_at FROM post WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2",
			u.ID, limit)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		defer rows.Close()
		posts := make([]FeedPost, 0, limit)
		for rows.Next() {
			var p FeedPost
			if err := rows.Scan(&p.ID, &p.Title, &p.Body, &p.CreatedAt); err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			p.CreatedAt = p.CreatedAt.UTC()
			posts = append(posts, p)
		}
		if err := rows.Err(); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, Feed{User: u, Posts: posts, Count: len(posts)})
	}).Methods("GET")

	app.HandleFunc("/posts/{id:[0-9]+}", func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(mux.Vars(r)["id"], 10, 64)
		if err != nil {
			jsonError(w, http.StatusNotFound, "not found")
			return
		}
		var p Post
		err = db.QueryRow("SELECT id, user_id, title, body, created_at FROM post WHERE id = $1", id).
			Scan(&p.ID, &p.UserID, &p.Title, &p.Body, &p.CreatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "not found")
			return
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		p.CreatedAt = p.CreatedAt.UTC()
		writeJSON(w, http.StatusOK, p)
	}).Methods("GET")

	app.HandleFunc("/posts/", func(w http.ResponseWriter, r *http.Request) {
		var in PostIn
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			jsonError(w, http.StatusBadRequest, err.Error())
			return
		}
		if msg := checkPost(in); msg != "" {
			jsonError(w, http.StatusBadRequest, msg)
			return
		}
		p := Post{UserID: userID(r), Title: *in.Title, Body: *in.Body}
		err := db.QueryRow("INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, created_at",
			p.UserID, p.Title, p.Body).Scan(&p.ID, &p.CreatedAt)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		p.CreatedAt = p.CreatedAt.UTC()
		writeJSON(w, http.StatusCreated, p)
	}).Methods("POST")
}

// checkPost is the hand-written body check: title 1-200 and body 1-5000
// characters, both required.
func checkPost(in PostIn) string {
	if in.Title == nil || in.Body == nil {
		return "title and body are required"
	}
	if n := utf8.RuneCountInString(*in.Title); n < 1 || n > 200 {
		return "title must be 1 to 200 characters"
	}
	if n := utf8.RuneCountInString(*in.Body); n < 1 || n > 5000 {
		return "body must be 1 to 5000 characters"
	}
	return ""
}
