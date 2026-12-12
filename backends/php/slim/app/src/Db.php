<?php

declare(strict_types=1);

namespace App;

use PDO;
use PDOStatement;

/**
 * One PDO connection per FrankenPHP worker thread, opened on first use and
 * kept across requests, with its prepared statements. Any PDO error drops
 * both, so the next request reconnects instead of reusing a broken session.
 */
final class Db
{
    private static ?PDO $pdo = null;

    /** @var array<string, PDOStatement> */
    private static array $statements = [];

    public static function connect(): PDO
    {
        $env = static fn (string $key, string $default): string => (getenv($key) ?: $default);
        $dsn = sprintf(
            'pgsql:host=%s;port=%s;dbname=%s',
            $env('DATABASE_HOST', 'db'),
            $env('DATABASE_PORT', '5432'),
            $env('DATABASE_NAME', 'postgres'),
        );

        return new PDO($dsn, $env('DATABASE_USER', 'postgres'), $env('DATABASE_PASSWORD', 'postgres'), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
    }

    public static function statement(string $sql): PDOStatement
    {
        if (self::$pdo === null) {
            self::$pdo = self::connect();
        }

        return self::$statements[$sql] ??= self::$pdo->prepare($sql);
    }

    public static function reset(): void
    {
        self::$statements = [];
        self::$pdo = null;
    }
}
