<?php

// Creates the notes table before the server starts. Waits up to 60 s for the
// database. Hand-written SQL, idempotent.

declare(strict_types=1);

require __DIR__ . '/../vendor/autoload.php';

$deadline = time() + 60;
while (true) {
    try {
        $pdo = App\Db::connect();
        break;
    } catch (PDOException $e) {
        if (time() >= $deadline) {
            fwrite(STDERR, "database not reachable: {$e->getMessage()}\n");
            exit(1);
        }
        sleep(1);
    }
}

$pdo->exec(<<<'SQL'
    CREATE TABLE IF NOT EXISTS notes (
        id BIGSERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL
    )
    SQL);
echo "migrated\n";
