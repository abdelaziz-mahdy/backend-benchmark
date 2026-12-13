# Dependencies from composer.lock; the lock was resolved for PHP 8.6.0, the
# runtime below, so the composer image's own PHP is not checked.
FROM composer:2.11.3 AS vendor
WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress --no-scripts --no-autoloader --ignore-platform-reqs
COPY . .
RUN composer dump-autoload --no-dev --optimize --no-scripts --ignore-platform-reqs

FROM dunglas/frankenphp:1.14.1-php8.6.0-trixie
# mbstring: the PHP 8.6 images no longer build it in (8.5 did); without it Laravel
# falls back to the slower symfony/polyfill-mbstring.
RUN install-php-extensions pdo_pgsql pcntl mbstring \
 && cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY php.ini "$PHP_INI_DIR/conf.d/zz-bench.ini"
ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr \
    LOG_LEVEL=error \
    DB_CONNECTION=pgsql \
    DB_SSLMODE=disable \
    SESSION_DRIVER=array \
    CACHE_STORE=array \
    QUEUE_CONNECTION=sync \
    BROADCAST_CONNECTION=null \
    OCTANE_SERVER=frankenphp
WORKDIR /app
COPY --from=vendor /app /app
RUN php artisan package:discover
EXPOSE 8000
CMD ["sh", "start.sh"]
