"""app_mix: a logged-in user's feed, posts and new posts, as async views.

Django ships no JWT support (django.contrib.auth is sessions and passwords),
so login_required below is a small view decorator around PyJWT: HS256,
signature and exp checked on every request. Only these views use it. Django
forms check the feed limit and the new post."""
import functools
import json
import os

import jwt
from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_POST

from .forms import FeedForm, PostForm
from .models import AppUser, Post

JWT_SECRET = os.getenv("JWT_SECRET", "")
POST_FIELDS = ("id", "user_id", "title", "body", "created_at")


def _user_id(request):
    """The token's user id, or None when the token is missing or bad."""
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme != "Bearer" or not token:
        return None
    try:
        claims = jwt.decode(token, JWT_SECRET, algorithms=["HS256"], options={"require": ["exp", "sub"]})
        return int(claims["sub"])
    except (jwt.InvalidTokenError, ValueError):
        return None


def login_required(view):
    @functools.wraps(view)
    async def wrapper(request, *args, **kwargs):
        user_id = _user_id(request)
        if user_id is None:
            response = JsonResponse({"error": "invalid or missing token"}, status=401)
            response["WWW-Authenticate"] = "Bearer"
            return response
        request.user_id = user_id
        return await view(request, *args, **kwargs)

    return wrapper


@require_GET
@login_required
async def feed(request):
    form = FeedForm(request.GET)
    if not form.is_valid():
        return JsonResponse({"errors": form.errors}, status=400)
    limit = form.cleaned_data["limit"]
    if limit is None:
        limit = 20
    user = await AppUser.objects.filter(pk=request.user_id).values("id", "name", "bio").afirst()
    if user is None:
        return JsonResponse({"error": "user not found"}, status=404)
    qs = (
        Post.objects.filter(user_id=user["id"])
        .order_by("-created_at", "-id")
        .values("id", "title", "body", "created_at")[:limit]
    )
    posts = [row async for row in qs]
    return JsonResponse({"user": user, "posts": posts, "count": len(posts)})


@require_GET
@login_required
async def post_detail(request, post_id):
    post = await Post.objects.filter(pk=post_id).values(*POST_FIELDS).afirst()
    if post is None:
        return JsonResponse({"error": "not found"}, status=404)
    return JsonResponse(post)


@require_POST
@login_required
async def create_post(request):
    try:
        data = json.loads(request.body)
    except ValueError:
        return JsonResponse({"error": "body is not JSON"}, status=400)
    form = PostForm(data if isinstance(data, dict) else {})
    if not form.is_valid():
        return JsonResponse({"errors": form.errors}, status=400)
    post = await Post.objects.acreate(user_id=request.user_id, **form.cleaned_data)
    return JsonResponse({f: getattr(post, f) for f in POST_FIELDS}, status=201)
