<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** app_mix user; the benchmark's database init script creates and fills the table. */
class AppUser extends Model
{
    protected $table = 'app_user';

    public $timestamps = false;
}
