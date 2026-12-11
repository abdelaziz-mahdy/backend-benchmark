# frozen_string_literal: true

class NotesController < ApplicationController
  def index
    limit = non_negative(params[:limit], 20)
    offset = non_negative(params[:offset], 0)
    render json: Note.select(:id, :title, :content).order(:id).limit(limit).offset(offset)
  end

  def create
    note = Note.create!(title: params[:title], content: params[:content])
    render json: note, status: :created
  end

  def show
    note = Note.select(:id, :title, :content).find_by(id: params[:id])
    if note
      render json: note
    else
      render json: { detail: "Not found" }, status: :not_found
    end
  end

  private

  def non_negative(value, fallback)
    n = Integer(value, exception: false)
    n && n >= 0 ? n : fallback
  end
end
