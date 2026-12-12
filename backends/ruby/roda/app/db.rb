# frozen_string_literal: true

require "pg"
require "connection_pool"

# Postgres access with the pg gem and hand-written SQL.
module DB
  PARAMS = {
    host: ENV.fetch("DATABASE_HOST", "db"),
    port: Integer(ENV.fetch("DATABASE_PORT", "5432")),
    dbname: ENV.fetch("DATABASE_NAME", "postgres"),
    user: ENV.fetch("DATABASE_USER", "postgres"),
    password: ENV.fetch("DATABASE_PASSWORD", "postgres")
  }.freeze

  CREATE_TABLE = <<~SQL
    CREATE TABLE IF NOT EXISTS notes (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      content TEXT NOT NULL
    )
  SQL

  STATEMENTS = {
    "health" => "SELECT 1 FROM notes LIMIT 1",
    "insert" => "INSERT INTO notes (title, content) VALUES ($1, $2) RETURNING id",
    "list" => "SELECT id, title, content FROM notes ORDER BY id LIMIT $1 OFFSET $2",
    "get" => "SELECT id, title, content FROM notes WHERE id = $1",
    # app_mix (app_user and post come from the benchmark's init script)
    "app_user" => "SELECT id, name, bio FROM app_user WHERE id = $1",
    "app_feed" => "SELECT id, title, body, created_at FROM post WHERE user_id = $1 " \
                  "ORDER BY created_at DESC, id DESC LIMIT $2",
    "app_post" => "SELECT id, user_id, title, body, created_at FROM post WHERE id = $1",
    "app_create" => "INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) " \
                    "RETURNING id, user_id, title, body, created_at"
  }.freeze

  def self.connect
    conn = PG.connect(**PARAMS)
    STATEMENTS.each { |name, sql| conn.prepare(name, sql) }
    conn
  end

  # One pool per Puma worker. connection_pool opens connections lazily on
  # first checkout, and the master process (preload_app!) never runs a query,
  # so no connection is opened before fork and shared by two workers.
  POOL_SIZE = Integer(ENV.fetch("DB_POOL", "10"))

  def self.pool
    @pool ||= ConnectionPool.new(size: POOL_SIZE, timeout: 5) { connect }
  end

  def self.exec(name, params)
    pool.with { |conn| conn.exec_prepared(name, params) }
  end
end
