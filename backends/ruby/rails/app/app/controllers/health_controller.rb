# frozen_string_literal: true

class HealthController < ApplicationController
  NO_DB_BODY = { message: "No db endpoint" }.to_json.freeze

  # Ready once the database answers and the migration has created the table.
  def show
    ActiveRecord::Base.with_connection { |conn| conn.select_value("SELECT 1 FROM notes LIMIT 1") }
    render plain: "ok"
  rescue ActiveRecord::ActiveRecordError => e
    render plain: "not ready: #{e.message}", status: :service_unavailable
  end

  def no_db
    render json: NO_DB_BODY
  end
end
