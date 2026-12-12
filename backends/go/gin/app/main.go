package main

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"sync"
	"sync/atomic"

	"github.com/gin-gonic/gin"
	_ "github.com/lib/pq"
)

type Note struct {
	ID      int    `json:"id"`
	Title   string `json:"title"`
	Content string `json:"content"`
}

type NoteIn struct {
	Title   string `json:"title" binding:"required"`
	Content string `json:"content" binding:"required"`
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	db, err := sql.Open("postgres", fmt.Sprintf("user=%s password=%s dbname=%s host=%s port=%s sslmode=disable",
		env("DATABASE_USER", "postgres"),
		env("DATABASE_PASSWORD", "postgres"),
		env("DATABASE_NAME", "postgres"),
		env("DATABASE_HOST", "db"),
		env("DATABASE_PORT", "5432"),
	))
	if err != nil {
		log.Fatalf("Unable to open database: %v", err)
	}
	// Same pool as go/mux: 20 connections, all kept idle.
	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(20)
	defer db.Close()

	migration, err := os.ReadFile("./migration.sql")
	if err != nil {
		log.Fatalf("Unable to read migration file: %v", err)
	}
	var migrated atomic.Bool
	// One process: a mutex keeps concurrent first /health calls from racing
	// on CREATE TABLE IF NOT EXISTS (pg_type unique violation).
	var migrateMu sync.Mutex

	// Release mode, and gin.New() rather than gin.Default(): no request logger.
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())

	r.GET("/health", func(c *gin.Context) {
		if !migrated.Load() {
			migrateMu.Lock()
			if !migrated.Load() {
				if _, err := db.Exec(string(migration)); err != nil {
					migrateMu.Unlock()
					c.String(http.StatusServiceUnavailable, "not ready: "+err.Error())
					return
				}
				migrated.Store(true)
			}
			migrateMu.Unlock()
		}
		c.String(http.StatusOK, "ok")
	})

	r.GET("/no_db_endpoint/", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"message": "No db endpoint"})
	})

	r.GET("/notes/", func(c *gin.Context) {
		limit := queryInt(c, "limit", 20)
		offset := queryInt(c, "offset", 0)
		rows, err := db.Query("SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2", limit, offset)
		if err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		defer rows.Close()
		notes := make([]Note, 0, limit)
		for rows.Next() {
			var n Note
			if err := rows.Scan(&n.ID, &n.Title, &n.Content); err != nil {
				c.String(http.StatusInternalServerError, err.Error())
				return
			}
			notes = append(notes, n)
		}
		if err := rows.Err(); err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		c.JSON(http.StatusOK, notes)
	})

	r.POST("/notes/", func(c *gin.Context) {
		var in NoteIn
		if err := c.ShouldBindJSON(&in); err != nil {
			c.String(http.StatusBadRequest, err.Error())
			return
		}
		n := Note{Title: in.Title, Content: in.Content}
		err := db.QueryRow("INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id", n.Title, n.Content).Scan(&n.ID)
		if err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		c.JSON(http.StatusCreated, n)
	})

	r.GET("/notes/:id", func(c *gin.Context) {
		id, err := strconv.Atoi(c.Param("id"))
		if err != nil {
			c.String(http.StatusNotFound, "not found")
			return
		}
		var n Note
		err = db.QueryRow("SELECT id, title, content FROM note WHERE id = $1", id).Scan(&n.ID, &n.Title, &n.Content)
		if errors.Is(err, sql.ErrNoRows) {
			c.String(http.StatusNotFound, "not found")
			return
		}
		if err != nil {
			c.String(http.StatusInternalServerError, err.Error())
			return
		}
		c.JSON(http.StatusOK, n)
	})

	registerApp(r, db)

	log.Println("Gin server running on port 8000")
	log.Fatal(r.Run(":8000"))
}

func queryInt(c *gin.Context, key string, fallback int) int {
	if v, err := strconv.Atoi(c.Query(key)); err == nil && v >= 0 {
		return v
	}
	return fallback
}
