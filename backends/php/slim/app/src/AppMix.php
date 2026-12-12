<?php

declare(strict_types=1);

namespace App;

use DateTimeImmutable;
use DateTimeZone;
use PDO;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Message\ServerRequestInterface as Request;
use Slim\App;
use Slim\Routing\RouteCollectorProxy;

/**
 * app_mix: a logged-in user's feed, posts and new posts, with hand-written
 * SQL. The tables and data come from the benchmark's own init script
 * (app_user, post). Only this route group runs the JWT middleware.
 */
final class AppMix
{
    public static function register(App $app): void
    {
        $app->group('', static function (RouteCollectorProxy $group): void {
            $group->get('/feed/', [self::class, 'feed']);
            $group->get('/posts/{id:[0-9]+}', [self::class, 'get']);
            $group->post('/posts/', [self::class, 'create']);
        })->add(new JwtAuth((string) getenv('JWT_SECRET')));
    }

    public static function feed(Request $request, Response $response): Response
    {
        $limit = $request->getQueryParams()['limit'] ?? '20';
        if (!is_string($limit) || !ctype_digit($limit) || (int) $limit < 1 || (int) $limit > 50) {
            return Routes::json($response, ['detail' => 'limit must be an integer from 1 to 50'], 400);
        }
        $userId = $request->getAttribute('user_id');
        $user = Routes::run('SELECT id, name, bio FROM app_user WHERE id = ?', static function ($stmt) use ($userId) {
            $stmt->bindValue(1, $userId, PDO::PARAM_INT);
            $stmt->execute();
            $row = $stmt->fetch();
            $stmt->closeCursor();

            return $row;
        });
        if ($user === false) {
            return Routes::json($response, ['detail' => 'user not found'], 404);
        }
        $posts = Routes::run(
            'SELECT id, title, body, created_at FROM post WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
            static function ($stmt) use ($userId, $limit) {
                $stmt->bindValue(1, $userId, PDO::PARAM_INT);
                $stmt->bindValue(2, (int) $limit, PDO::PARAM_INT);
                $stmt->execute();

                return $stmt->fetchAll();
            },
        );
        foreach ($posts as &$post) {
            $post['created_at'] = self::isoTime($post['created_at']);
        }
        unset($post);

        return Routes::json($response, ['user' => $user, 'posts' => $posts, 'count' => count($posts)]);
    }

    /** @param array{id: string} $args */
    public static function get(Request $request, Response $response, array $args): Response
    {
        $post = Routes::run(
            'SELECT id, user_id, title, body, created_at FROM post WHERE id = ?',
            static function ($stmt) use ($args) {
                $stmt->bindValue(1, (int) $args['id'], PDO::PARAM_INT);
                $stmt->execute();
                $row = $stmt->fetch();
                $stmt->closeCursor();

                return $row;
            },
        );
        if ($post === false) {
            return Routes::json($response, ['detail' => 'Not found'], 404);
        }
        $post['created_at'] = self::isoTime($post['created_at']);

        return Routes::json($response, $post);
    }

    public static function create(Request $request, Response $response): Response
    {
        $body = json_decode((string) $request->getBody(), true);
        $title = is_array($body) ? ($body['title'] ?? null) : null;
        $text = is_array($body) ? ($body['body'] ?? null) : null;
        if (!is_string($title) || !is_string($text)
            || mb_strlen($title) < 1 || mb_strlen($title) > 200
            || mb_strlen($text) < 1 || mb_strlen($text) > 5000) {
            return Routes::json($response, ['detail' => 'title (1-200 characters) and body (1-5000) are required strings'], 422);
        }
        $post = Routes::run(
            'INSERT INTO post (user_id, title, body) VALUES (?, ?, ?) RETURNING id, user_id, title, body, created_at',
            static function ($stmt) use ($request, $title, $text) {
                $stmt->execute([$request->getAttribute('user_id'), $title, $text]);
                $row = $stmt->fetch();
                $stmt->closeCursor();

                return $row;
            },
        );
        $post['created_at'] = self::isoTime($post['created_at']);

        return Routes::json($response, $post, 201);
    }

    /** Postgres's timestamptz text ("2026-01-01 00:00:00+00") as ISO 8601 in UTC. */
    private static function isoTime(string $value): string
    {
        return (new DateTimeImmutable($value))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.u\Z');
    }
}
