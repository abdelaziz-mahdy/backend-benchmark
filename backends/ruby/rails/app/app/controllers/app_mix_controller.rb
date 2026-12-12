# frozen_string_literal: true

# app_mix: a logged-in user's feed, posts and new posts. The before_action
# checks the HS256 bearer JWT with the jwt gem (signature and exp) on every
# request; only this controller has it.
class AppMixController < ApplicationController
  JWT_SECRET = ENV.fetch("JWT_SECRET", "")
  POST_COLUMNS = %i[id user_id title body created_at].freeze

  before_action :authenticate_user

  def feed
    limit = params.key?(:limit) ? Integer(params[:limit], exception: false) : 20
    unless limit && limit.between?(1, 50)
      return render json: { detail: "limit must be an integer from 1 to 50" }, status: :bad_request
    end

    user = AppUser.select(:id, :name, :bio).find_by(id: @user_id)
    return render json: { detail: "user not found" }, status: :not_found unless user

    posts = Post.select(:id, :title, :body, :created_at)
                .where(user_id: user.id)
                .order(created_at: :desc, id: :desc)
                .limit(limit)
                .to_a
    render json: { user: user, posts: posts, count: posts.size }
  end

  def show
    post = Post.select(*POST_COLUMNS).find_by(id: params[:id])
    if post
      render json: post
    else
      render json: { detail: "Not found" }, status: :not_found
    end
  end

  def create
    post = Post.new(user_id: @user_id, title: params[:title], body: params[:body])
    if post.save
      render json: post.as_json(only: POST_COLUMNS), status: :created
    else
      render json: { detail: post.errors }, status: :unprocessable_content
    end
  end

  private

  def authenticate_user
    scheme, token = request.authorization.to_s.split(" ", 2)
    raise JWT::DecodeError, "missing bearer token" unless scheme == "Bearer" && token.present?

    claims, = JWT.decode(token, JWT_SECRET, true, algorithm: "HS256", required_claims: %w[exp sub])
    @user_id = Integer(claims["sub"])
  rescue JWT::DecodeError, ArgumentError, TypeError
    response.headers["WWW-Authenticate"] = "Bearer"
    render json: { detail: "invalid or missing token" }, status: :unauthorized
  end
end
