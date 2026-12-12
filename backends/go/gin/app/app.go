// The app_mix routes: a logged-in user's feed, posts and new posts. The
// tables and data come from the benchmark's own init script (app_user, post).
package main

import (
	"database/sql"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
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

type Post struct {
	ID        int64     `json:"id"`
	UserID    int       `json:"user_id"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
}

type PostIn struct {
	Title string `json:"title" binding:"required,max=200"`
	Body  string `json:"body" binding:"required,max=5000"`
}

const userKey = "user_id"

// requireUser is the JWT check: an HS256 token signed with JWT_SECRET, not
// expired, whose subject is a user id. Only the app_mix routes use it.
func requireUser(secret []byte) gin.HandlerFunc {
	parser := jwt.NewParser(jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired())
	key := func(*jwt.Token) (any, error) { return secret, nil }
	return func(c *gin.Context) {
		raw, ok := strings.CutPrefix(c.GetHeader("Authorization"), "Bearer ")
		if !ok || raw == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "missing bearer token"})
			return
		}
		var claims jwt.RegisteredClaims
		if _, err := parser.ParseWithClaims(raw, &claims, key); err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid token"})
			return
		}
		id, err := strconv.Atoi(claims.Subject)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid subject"})
			return
		}
		c.Set(userKey, id)
		c.Next()
	}
}

func registerApp(r *gin.Engine, db *sql.DB) {
	app := r.Group("/", requireUser([]byte(os.Getenv("JWT_SECRET"))))

	app.GET("/feed/", func(c *gin.Context) {
		limit := 20
		if v, ok := c.GetQuery("limit"); ok {
			n, err := strconv.Atoi(v)
			if err != nil || n < 1 || n > 50 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "limit must be an integer from 1 to 50"})
				return
			}
			limit = n
		}
		var u AppUser
		err := db.QueryRow("SELECT id, name, bio FROM app_user WHERE id = $1", c.GetInt(userKey)).
			Scan(&u.ID, &u.Name, &u.Bio)
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
			return
		}
		if err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		rows, err := db.Query(
			"SELECT id, title, body, created_at FROM post WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2",
			u.ID, limit)
		if err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		defer rows.Close()
		posts := make([]FeedPost, 0, limit)
		for rows.Next() {
			var p FeedPost
			if err := rows.Scan(&p.ID, &p.Title, &p.Body, &p.CreatedAt); err != nil {
				c.String(http.StatusInternalServerError, err.Error())
				return
			}
			p.CreatedAt = p.CreatedAt.UTC()
			posts = append(posts, p)
		}
		if err := rows.Err(); err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		c.JSON(http.StatusOK, gin.H{"user": u, "posts": posts, "count": len(posts)})
	})

	app.GET("/posts/:id", func(c *gin.Context) {
		id, err := strconv.ParseInt(c.Param("id"), 10, 64)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
			return
		}
		var p Post
		err = db.QueryRow("SELECT id, user_id, title, body, created_at FROM post WHERE id = $1", id).
			Scan(&p.ID, &p.UserID, &p.Title, &p.Body, &p.CreatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
			return
		}
		if err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		p.CreatedAt = p.CreatedAt.UTC()
		c.JSON(http.StatusOK, p)
	})

	app.POST("/posts/", func(c *gin.Context) {
		var in PostIn
		if err := c.ShouldBindJSON(&in); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		p := Post{UserID: c.GetInt(userKey), Title: in.Title, Body: in.Body}
		err := db.QueryRow("INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, created_at",
			p.UserID, p.Title, p.Body).Scan(&p.ID, &p.CreatedAt)
		if err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		p.CreatedAt = p.CreatedAt.UTC()
		c.JSON(http.StatusCreated, p)
	})
}
