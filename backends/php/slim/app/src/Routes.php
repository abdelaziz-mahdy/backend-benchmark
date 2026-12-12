<?php

declare(strict_types=1);

namespace App;

use PDO;
use PDOException;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Message\ServerRequestInterface as Request;
use Slim\App;

final class Routes
{
    public static function register(App $app): void
    {
        $app->get('/health', [self::class, 'health']);
        $app->get('/no_db_endpoint/', [self::class, 'noDb']);
        $app->post('/notes/', [self::class, 'create']);
        $app->get('/notes/', [self::class, 'list']);
        $app->get('/notes/{id:[0-9]+}', [self::class, 'get']);
    }

    public static function health(Request $request, Response $response): Response
    {
        try {
            $stmt = Db::statement('SELECT 1 FROM notes LIMIT 1');
            $stmt->execute();
            $stmt->closeCursor();
        } catch (PDOException $e) {
            Db::reset();
            $response->getBody()->write('not ready: ' . $e->getMessage());

            return $response->withStatus(503);
        }
        $response->getBody()->write('ok');

        return $response;
    }

    public static function noDb(Request $request, Response $response): Response
    {
        return self::json($response, ['message' => 'No db endpoint']);
    }

    public static function create(Request $request, Response $response): Response
    {
        $body = json_decode((string) $request->getBody(), true);
        if (!is_array($body) || !is_string($body['title'] ?? null) || !is_string($body['content'] ?? null)) {
            return self::json($response, ['detail' => 'title and content are required strings'], 422);
        }
        $row = self::run(
            'INSERT INTO notes (title, content) VALUES (?, ?) RETURNING id, title, content',
            static function ($stmt) use ($body) {
                $stmt->execute([$body['title'], $body['content']]);

                return $stmt->fetch();
            },
        );

        return self::json($response, $row, 201);
    }

    public static function list(Request $request, Response $response): Response
    {
        $query = $request->getQueryParams();
        $limit = self::nonNegative($query['limit'] ?? null, 20);
        $offset = self::nonNegative($query['offset'] ?? null, 0);
        $rows = self::run(
            'SELECT id, title, content FROM notes ORDER BY id LIMIT ? OFFSET ?',
            static function ($stmt) use ($limit, $offset) {
                $stmt->bindValue(1, $limit, PDO::PARAM_INT);
                $stmt->bindValue(2, $offset, PDO::PARAM_INT);
                $stmt->execute();

                return $stmt->fetchAll();
            },
        );

        return self::json($response, $rows);
    }

    /** @param array{id: string} $args */
    public static function get(Request $request, Response $response, array $args): Response
    {
        $row = self::run(
            'SELECT id, title, content FROM notes WHERE id = ?',
            static function ($stmt) use ($args) {
                $stmt->bindValue(1, (int) $args['id'], PDO::PARAM_INT);
                $stmt->execute();
                $row = $stmt->fetch();
                $stmt->closeCursor();

                return $row;
            },
        );
        if ($row === false) {
            return self::json($response, ['detail' => 'Not found'], 404);
        }

        return self::json($response, $row);
    }

    /**
     * Runs one prepared statement; a PDO error drops the worker's connection
     * so the next request starts on a fresh one.
     */
    private static function run(string $sql, callable $work): mixed
    {
        try {
            return $work(Db::statement($sql));
        } catch (PDOException $e) {
            Db::reset();
            throw $e;
        }
    }

    private static function nonNegative(mixed $value, int $fallback): int
    {
        if (!is_string($value) || !ctype_digit($value)) {
            return $fallback;
        }

        return (int) $value;
    }

    private static function json(Response $response, mixed $data, int $status = 200): Response
    {
        $response->getBody()->write(json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

        return $response->withHeader('Content-Type', 'application/json')->withStatus($status);
    }
}
