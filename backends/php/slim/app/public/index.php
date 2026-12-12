<?php

// FrankenPHP worker script: the Slim app is built once per worker thread and
// then serves requests in a loop (https://frankenphp.dev/docs/worker/).

declare(strict_types=1);

use App\AppMix;
use App\Routes;
use Slim\Factory\AppFactory;

require __DIR__ . '/../vendor/autoload.php';

$app = AppFactory::create();
$app->addRoutingMiddleware();
// Errors become plain 404/405/500 responses; nothing is logged per request.
$app->addErrorMiddleware(false, false, false);
Routes::register($app);
AppMix::register($app);

$handler = static function () use ($app): void {
    // Builds the PSR-7 request from this request's superglobals and emits the response.
    $app->run();
};

$maxRequests = (int) ($_SERVER['MAX_REQUESTS'] ?? 0);
for ($n = 0; !$maxRequests || $n < $maxRequests; ++$n) {
    $keepRunning = \frankenphp_handle_request($handler);
    gc_collect_cycles();
    if (!$keepRunning) {
        break;
    }
}
