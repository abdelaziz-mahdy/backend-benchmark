# frozen_string_literal: true

require "json"
require "jwt"
require "roda"
require "time"
require_relative "db"

class App < Roda
  NO_DB_BODY = JSON.generate({ message: "No db endpoint" }).freeze
  JSON_HEADERS = { "content-type" => "application/json" }.freeze

  route do |r|
    r.get "health" do
      DB.exec("health", [])
      "ok"
    rescue PG::Error => e
      response.status = 503
      "not ready: #{e.message}"
    end

    r.get "no_db_endpoint/" do
      response["content-type"] = "application/json"
      NO_DB_BODY
    end

    r.on "notes" do
      r.is "" do
        r.get do
          limit = non_negative(r.params["limit"], 20)
          offset = non_negative(r.params["offset"], 0)
          rows = DB.exec("list", [limit, offset]).map { |row| note(row) }
          json(rows)
        end

        r.post do
          body = JSON.parse(r.body.read)
          title = body["title"].to_s
          content = body["content"].to_s
          id = DB.exec("insert", [title, content]).getvalue(0, 0).to_i
          response.status = 201
          json({ id: id, title: title, content: content })
        end
      end

      r.get Integer do |id|
        result = DB.exec("get", [id])
        if result.ntuples.zero?
          response.status = 404
          json({ detail: "Not found" })
        else
          json(note(result[0]))
        end
      end
    end

    # app_mix: a logged-in user's feed, posts and new posts. Only these
    # branches run the JWT check (the jwt gem: HS256, signature and exp).
    r.is "feed/" do
      r.get do
        user_id = authenticate!
        limit = r.params.key?("limit") ? Integer(r.params["limit"], exception: false) : 20
        halt_json(400, { detail: "limit must be an integer from 1 to 50" }) unless limit&.between?(1, 50)
        users = DB.exec("app_user", [user_id])
        halt_json(404, { detail: "user not found" }) if users.ntuples.zero?
        user = users[0]
        posts = DB.exec("app_feed", [user_id, limit]).map do |row|
          { id: row["id"].to_i, title: row["title"], body: row["body"], created_at: iso_time(row["created_at"]) }
        end
        json({ user: { id: user["id"].to_i, name: user["name"], bio: user["bio"] }, posts: posts, count: posts.size })
      end
    end

    r.on "posts" do
      r.get Integer do |id|
        authenticate!
        result = DB.exec("app_post", [id])
        halt_json(404, { detail: "Not found" }) if result.ntuples.zero?
        json(post(result[0]))
      end

      r.is "" do
        r.post do
          user_id = authenticate!
          body = begin
            JSON.parse(r.body.read)
          rescue JSON::ParserError
            nil
          end
          title = body["title"] if body.is_a?(Hash)
          text = body["body"] if body.is_a?(Hash)
          unless title.is_a?(String) && text.is_a?(String) &&
                 title.length.between?(1, 200) && text.length.between?(1, 5000)
            halt_json(422, { detail: "title (1-200 characters) and body (1-5000) are required strings" })
          end
          response.status = 201
          json(post(DB.exec("app_create", [user_id, title, text])[0]))
        end
      end
    end
  end

  JWT_SECRET = ENV.fetch("JWT_SECRET", "")

  private

  # The token's user id; answers 401 and stops the request when the bearer
  # token is missing or bad.
  def authenticate!
    scheme, token = request.env["HTTP_AUTHORIZATION"].to_s.split(" ", 2)
    raise JWT::DecodeError, "missing bearer token" unless scheme == "Bearer" && token && !token.empty?

    claims, = JWT.decode(token, JWT_SECRET, true, algorithm: "HS256", required_claims: %w[exp sub])
    Integer(claims["sub"])
  rescue JWT::DecodeError, ArgumentError, TypeError
    response["www-authenticate"] = "Bearer"
    halt_json(401, { detail: "invalid or missing token" })
  end

  def halt_json(status, value)
    response.status = status
    response.write(json(value))
    request.halt
  end

  def post(row)
    { id: row["id"].to_i, user_id: row["user_id"].to_i, title: row["title"], body: row["body"],
      created_at: iso_time(row["created_at"]) }
  end

  # Postgres's timestamptz text ("2026-01-01 00:00:00+00") as ISO 8601 in UTC.
  def iso_time(value)
    Time.parse(value).utc.iso8601(6)
  end

  def note(row)
    { id: row["id"].to_i, title: row["title"], content: row["content"] }
  end

  def json(value)
    response["content-type"] = "application/json"
    JSON.generate(value)
  end

  def non_negative(value, fallback)
    n = Integer(value, exception: false)
    n && n >= 0 ? n : fallback
  end
end
