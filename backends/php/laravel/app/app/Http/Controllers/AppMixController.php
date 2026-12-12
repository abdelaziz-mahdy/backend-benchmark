<?php

namespace App\Http\Controllers;

use App\Models\AppUser;
use App\Models\Post;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

/**
 * app_mix: a logged-in user's feed, posts and new posts. Every route here sits
 * behind the AuthenticateJwt middleware (routes/api.php), which puts the
 * token's user id in the request attributes.
 */
class AppMixController extends Controller
{
    private const POST_COLUMNS = ['id', 'user_id', 'title', 'body', 'created_at'];

    public function feed(Request $request): JsonResponse
    {
        $query = Validator::make($request->query(), ['limit' => ['sometimes', 'integer', 'between:1,50']]);
        if ($query->fails()) {
            return response()->json(['detail' => $query->errors()], 400);
        }
        $limit = (int) $request->query('limit', 20);
        $user = AppUser::query()->find($request->attributes->get('user_id'), ['id', 'name', 'bio']);
        if ($user === null) {
            return response()->json(['detail' => 'user not found'], 404);
        }
        $posts = Post::query()
            ->where('user_id', $user->id)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit($limit)
            ->get(['id', 'title', 'body', 'created_at']);

        return response()->json(['user' => $user, 'posts' => $posts, 'count' => $posts->count()]);
    }

    public function show(int $id): JsonResponse
    {
        $post = Post::query()->find($id, self::POST_COLUMNS);
        if ($post === null) {
            return response()->json(['detail' => 'Not found'], 404);
        }

        return response()->json($post);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'between:1,200'],
            'body' => ['required', 'string', 'between:1,5000'],
        ]);
        $post = Post::create([...$data, 'user_id' => $request->attributes->get('user_id')]);

        return response()->json($post, 201);
    }
}
