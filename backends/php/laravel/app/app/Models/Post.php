<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** app_mix post; the benchmark's database init script creates and fills the table. */
class Post extends Model
{
    protected $table = 'post';

    // Eloquent stamps created_at on insert; the table has no updated_at.
    const UPDATED_AT = null;

    protected $fillable = ['user_id', 'title', 'body'];
}
