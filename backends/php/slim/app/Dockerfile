# Dependencies from composer.lock; the lock was resolved for PHP 8.6.0, the
# runtime below, so the composer image's own PHP is not checked.
FROM composer:2.11.3 AS vendor
WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress --no-scripts --no-autoloader --ignore-platform-reqs
COPY . .
RUN composer dump-autoload --no-dev --classmap-authoritative --ignore-platform-reqs

FROM dunglas/frankenphp:1.14.1-php8.6.0-trixie
# mbstring: the PHP 8.6 images no longer build it in (8.5 did); mb_strlen checks the post lengths.
RUN install-php-extensions pdo_pgsql mbstring \
 && cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY php.ini "$PHP_INI_DIR/conf.d/zz-bench.ini"
WORKDIR /app
COPY --from=vendor /app /app
EXPOSE 8000
CMD ["sh", "start.sh"]
