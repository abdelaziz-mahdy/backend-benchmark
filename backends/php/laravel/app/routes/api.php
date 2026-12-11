<?php

use App\Http\Controllers\NoteController;
use Illuminate\Support\Facades\Route;

// Loaded with the "api" middleware group and no /api prefix (bootstrap/app.php):
// no sessions, cookies or CSRF.
Route::get('/health', [NoteController::class, 'health']);
Route::get('/no_db_endpoint/', [NoteController::class, 'noDb']);
Route::post('/notes/', [NoteController::class, 'store']);
Route::get('/notes/', [NoteController::class, 'index']);
Route::get('/notes/{id}', [NoteController::class, 'show'])->whereNumber('id');
