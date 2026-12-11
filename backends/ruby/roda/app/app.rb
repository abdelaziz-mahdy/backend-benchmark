# frozen_string_literal: true

require "json"
require "roda"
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
  end

  private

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
