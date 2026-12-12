<?php

declare(strict_types=1);

namespace App;

use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface as Handler;
use Slim\Psr7\Response as SlimResponse;
use Throwable;

/**
 * The app_mix login check, a PSR-15 middleware on the app_mix route group:
 * firebase/php-jwt checks the HS256 bearer token (signature and exp) on every
 * request and puts the user id in the request attribute "user_id". Slim ships
 * no auth of its own.
 */
final class JwtAuth implements MiddlewareInterface
{
    public function __construct(private readonly string $secret)
    {
    }

    public function process(Request $request, Handler $handler): Response
    {
        $header = $request->getHeaderLine('Authorization');
        if (!str_starts_with($header, 'Bearer ') || ($token = substr($header, 7)) === '') {
            return self::unauthorized();
        }
        try {
            $claims = JWT::decode($token, new Key($this->secret, 'HS256'));
        } catch (Throwable) {
            return self::unauthorized();
        }
        if (!isset($claims->exp) || !is_string($claims->sub ?? null) || !ctype_digit($claims->sub)) {
            return self::unauthorized();
        }

        return $handler->handle($request->withAttribute('user_id', (int) $claims->sub));
    }

    private static function unauthorized(): Response
    {
        $response = new SlimResponse(401);
        $response->getBody()->write('{"detail":"invalid or missing token"}');

        return $response->withHeader('Content-Type', 'application/json')->withHeader('WWW-Authenticate', 'Bearer');
    }
}
