<?php

namespace App\Http\Middleware;

use Closure;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * The app_mix login check. Laravel's own guards are session or Sanctum
 * (database) tokens, so an HS256 bearer JWT is checked here with
 * firebase/php-jwt: signature and exp on every request. Only the app_mix
 * routes use this middleware.
 */
class AuthenticateJwt
{
    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken();
        if (! $token) {
            return $this->unauthorized();
        }
        try {
            $claims = JWT::decode($token, new Key(config('services.jwt.secret'), 'HS256'));
        } catch (Throwable) {
            return $this->unauthorized();
        }
        if (! isset($claims->exp) || ! is_string($claims->sub ?? null) || ! ctype_digit($claims->sub)) {
            return $this->unauthorized();
        }
        $request->attributes->set('user_id', (int) $claims->sub);

        return $next($request);
    }

    private function unauthorized(): JsonResponse
    {
        return response()->json(['detail' => 'invalid or missing token'], 401, ['WWW-Authenticate' => 'Bearer']);
    }
}
