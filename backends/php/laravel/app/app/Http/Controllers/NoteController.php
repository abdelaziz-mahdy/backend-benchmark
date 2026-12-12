<?php

namespace App\Http\Controllers;

use App\Models\Note;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Throwable;

class NoteController extends Controller
{
    public function health(): Response
    {
        try {
            DB::table('notes')->select('id')->limit(1)->get();
        } catch (Throwable $e) {
            return response('not ready: '.$e->getMessage(), 503);
        }

        return response('ok');
    }

    public function noDb(): JsonResponse
    {
        return response()->json(['message' => 'No db endpoint']);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string'],
            'content' => ['required', 'string'],
        ]);

        return response()->json(Note::create($data)->only(['id', 'title', 'content']), 201);
    }

    public function index(Request $request): JsonResponse
    {
        $notes = Note::query()
            ->orderBy('id')
            ->offset($this->nonNegative($request->query('offset'), 0))
            ->limit($this->nonNegative($request->query('limit'), 20))
            ->get(['id', 'title', 'content']);

        return response()->json($notes);
    }

    public function show(int $id): JsonResponse
    {
        $note = Note::query()->find($id, ['id', 'title', 'content']);
        if ($note === null) {
            return response()->json(['detail' => 'Not found'], 404);
        }

        return response()->json($note);
    }

    private function nonNegative(mixed $value, int $fallback): int
    {
        return is_string($value) && ctype_digit($value) ? (int) $value : $fallback;
    }
}
