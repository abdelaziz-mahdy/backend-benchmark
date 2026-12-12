#include <drogon/drogon.h>

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <string>
#include <thread>

#include "app_mix.h"

using namespace drogon;
using Callback = std::function<void(const HttpResponsePtr &)>;

static std::string env(const char *key, const char *fallback)
{
    const char *value = std::getenv(key);
    return (value && *value) ? value : fallback;
}

static long parseNonNegative(const std::string &text, long fallback)
{
    if (text.empty())
        return fallback;
    char *end = nullptr;
    long value = std::strtol(text.c_str(), &end, 10);
    return (end && *end == '\0' && value >= 0) ? value : fallback;
}

static Json::Value toJson(const orm::Row &row)
{
    Json::Value note;
    note["id"] = row[0].as<int>();
    note["title"] = row[1].as<std::string>();
    note["content"] = row[2].as<std::string>();
    return note;
}

static HttpResponsePtr status(HttpStatusCode code)
{
    auto resp = HttpResponse::newHttpResponse();
    resp->setStatusCode(code);
    return resp;
}

// Handlers run on the IO threads, which own the fast DB client's connections.
static std::function<void(const orm::DrogonDbException &)> onDbError(
    std::shared_ptr<Callback> cb)
{
    return [cb](const orm::DrogonDbException &e) {
        auto resp = HttpResponse::newHttpResponse();
        resp->setStatusCode(k500InternalServerError);
        resp->setBody(e.base().what());
        (*cb)(resp);
    };
}

static const char *kCreateTable =
    "CREATE TABLE IF NOT EXISTS notes (id SERIAL PRIMARY KEY, "
    "title TEXT NOT NULL, content TEXT NOT NULL)";

int main()
{
    const std::string host = env("DATABASE_HOST", "db");
    const std::string port = env("DATABASE_PORT", "5432");
    const std::string name = env("DATABASE_NAME", "postgres");
    const std::string user = env("DATABASE_USER", "postgres");
    const std::string password = env("DATABASE_PASSWORD", "postgres");
    const size_t cpus = static_cast<size_t>(
        std::max(1L, parseNonNegative(env("BENCH_CPUS", "2"), 2)));

    // Create the table once, before serving, on a short-lived client.
    {
        auto setup = orm::DbClient::newPgClient(
            "host=" + host + " port=" + port + " dbname=" + name +
                " user=" + user + " password=" + password,
            1);
        for (int attempt = 1;; ++attempt)
        {
            try
            {
                setup->execSqlSync(kCreateTable);
                break;
            }
            catch (const orm::DrogonDbException &e)
            {
                if (attempt >= 30)
                {
                    LOG_FATAL << "could not create table: " << e.base().what();
                    return 1;
                }
                std::this_thread::sleep_for(std::chrono::seconds(1));
            }
        }
    }

    // Fast (lock-free) client: its connections live on the IO loops,
    // 10 per loop x 2 loops = 20 in total.
    orm::PostgresConfig db{};
    db.host = host;
    db.port = static_cast<unsigned short>(std::stoi(port));
    db.databaseName = name;
    db.username = user;
    db.password = password;
    db.connectionNumber = 20 / cpus > 0 ? 20 / cpus : 1;
    db.name = "default";
    db.isFast = true;
    db.timeout = -1.0;
    db.autoBatch = false;

    app().registerHandler(
        "/health",
        [](const HttpRequestPtr &, Callback &&callback) {
            auto cb = std::make_shared<Callback>(std::move(callback));
            app().getFastDbClient()->execSqlAsync(
                "SELECT 1 FROM notes LIMIT 1",
                [cb](const orm::Result &) {
                    auto resp = HttpResponse::newHttpResponse();
                    resp->setBody("ok");
                    (*cb)(resp);
                },
                [cb](const orm::DrogonDbException &e) {
                    auto resp = HttpResponse::newHttpResponse();
                    resp->setStatusCode(k503ServiceUnavailable);
                    resp->setBody(e.base().what());
                    (*cb)(resp);
                });
        },
        {Get});

    app().registerHandler(
        "/no_db_endpoint/",
        [](const HttpRequestPtr &, Callback &&callback) {
            Json::Value body;
            body["message"] = "No db endpoint";
            callback(HttpResponse::newHttpJsonResponse(body));
        },
        {Get});

    app().registerHandler(
        "/notes/",
        [](const HttpRequestPtr &req, Callback &&callback) {
            auto cb = std::make_shared<Callback>(std::move(callback));
            if (req->method() == Post)
            {
                auto json = req->getJsonObject();
                if (!json || !(*json)["title"].isString() ||
                    !(*json)["content"].isString())
                {
                    (*cb)(status(k400BadRequest));
                    return;
                }
                app().getFastDbClient()->execSqlAsync(
                    "INSERT INTO notes (title, content) VALUES ($1, $2) "
                    "RETURNING id, title, content",
                    [cb](const orm::Result &r) {
                        auto resp = HttpResponse::newHttpJsonResponse(toJson(r[0]));
                        resp->setStatusCode(k201Created);
                        (*cb)(resp);
                    },
                    onDbError(cb),
                    (*json)["title"].asString(),
                    (*json)["content"].asString());
                return;
            }
            const int64_t limit = parseNonNegative(req->getParameter("limit"), 20);
            const int64_t offset = parseNonNegative(req->getParameter("offset"), 0);
            app().getFastDbClient()->execSqlAsync(
                "SELECT id, title, content FROM notes ORDER BY id LIMIT $1 OFFSET $2",
                [cb](const orm::Result &r) {
                    Json::Value notes(Json::arrayValue);
                    for (const auto &row : r)
                        notes.append(toJson(row));
                    (*cb)(HttpResponse::newHttpJsonResponse(notes));
                },
                onDbError(cb),
                limit,
                offset);
        },
        {Get, Post});

    app().registerHandler(
        "/notes/{id}",
        [](const HttpRequestPtr &, Callback &&callback, const std::string &idText) {
            auto cb = std::make_shared<Callback>(std::move(callback));
            const long id = parseNonNegative(idText, -1);
            if (id < 0 || id > INT32_MAX)
            {
                (*cb)(status(k404NotFound));
                return;
            }
            app().getFastDbClient()->execSqlAsync(
                "SELECT id, title, content FROM notes WHERE id = $1",
                [cb](const orm::Result &r) {
                    if (r.empty())
                    {
                        (*cb)(status(k404NotFound));
                        return;
                    }
                    (*cb)(HttpResponse::newHttpJsonResponse(toJson(r[0])));
                },
                onDbError(cb),
                static_cast<int32_t>(id));
        },
        {Get});

    registerAppMix();

    app()
        .setLogLevel(trantor::Logger::kWarn)
        .setThreadNum(cpus)
        .addDbClient(db)
        .addListener("0.0.0.0", 8000)
        .run();
    return 0;
}
