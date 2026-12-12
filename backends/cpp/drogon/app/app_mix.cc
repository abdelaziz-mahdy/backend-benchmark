// The app_mix routes: a logged-in user's feed, posts and new posts. The
// tables and data come from the benchmark's own init script (app_user, post).
#include "app_mix.h"

#include <drogon/HttpFilter.h>
#include <drogon/drogon.h>
#include <jwt-cpp/jwt.h>

#include <cstdint>
#include <cstdlib>
#include <string>

using namespace drogon;
using Callback = std::function<void(const HttpResponsePtr &)>;

namespace
{
const char *kUserKey = "user_id";

HttpResponsePtr jsonError(HttpStatusCode code, const std::string &message)
{
    Json::Value body;
    body["error"] = message;
    auto resp = HttpResponse::newHttpJsonResponse(body);
    resp->setStatusCode(code);
    return resp;
}

std::function<void(const orm::DrogonDbException &)> onDbError(std::shared_ptr<Callback> cb)
{
    return [cb](const orm::DrogonDbException &e) {
        auto resp = HttpResponse::newHttpResponse();
        resp->setStatusCode(k500InternalServerError);
        resp->setBody(e.base().what());
        (*cb)(resp);
    };
}

// Postgres sends a timestamptz as "2026-01-01 00:00:00+00" (the session
// time zone is UTC); the contract wants ISO 8601, "2026-01-01T00:00:00Z".
std::string isoUtc(std::string text)
{
    auto space = text.find(' ');
    if (space != std::string::npos)
        text[space] = 'T';
    if (text.size() > 3 && text.compare(text.size() - 3, 3, "+00") == 0)
        text.replace(text.size() - 3, 3, "Z");
    return text;
}

// Characters, not bytes: count every byte that does not continue a UTF-8 sequence.
size_t utf8Length(const std::string &s)
{
    size_t n = 0;
    for (unsigned char c : s)
        if ((c & 0xC0) != 0x80)
            ++n;
    return n;
}

bool parseLimit(const std::string &text, int64_t &out)
{
    if (text.empty() || text.size() > 3)
        return false;
    for (char c : text)
        if (c < '0' || c > '9')
            return false;
    out = std::strtol(text.c_str(), nullptr, 10);
    return out >= 1 && out <= 50;
}

Json::Value postJson(const orm::Row &row)
{
    Json::Value post;
    post["id"] = static_cast<Json::Int64>(row["id"].as<int64_t>());
    post["user_id"] = row["user_id"].as<int>();
    post["title"] = row["title"].as<std::string>();
    post["body"] = row["body"].as<std::string>();
    post["created_at"] = isoUtc(row["created_at"].as<std::string>());
    return post;
}

int userId(const HttpRequestPtr &req)
{
    return req->attributes()->get<int>(kUserKey);
}
}  // namespace

/// Drogon filter on the app_mix routes only: checks the HS256 bearer token
/// with jwt-cpp (signature, alg and exp) and puts its user id on the request.
class JwtFilter : public HttpFilter<JwtFilter>
{
  public:
    JwtFilter()
        : verifier_(jwt::verify().allow_algorithm(jwt::algorithm::hs256{secret()}))
    {
    }

    void doFilter(const HttpRequestPtr &req,
                  FilterCallback &&fcb,
                  FilterChainCallback &&fccb) override
    {
        const std::string &auth = req->getHeader("authorization");
        const std::string prefix = "Bearer ";
        if (auth.size() > prefix.size() && auth.compare(0, prefix.size(), prefix) == 0)
        {
            try
            {
                auto decoded = jwt::decode(auth.substr(prefix.size()));
                // verify checks exp when present; the contract requires one.
                if (decoded.has_expires_at())
                {
                    verifier_.verify(decoded);
                    req->attributes()->insert(kUserKey, std::stoi(decoded.get_subject()));
                    fccb();
                    return;
                }
            }
            catch (const std::exception &)
            {
            }
        }
        fcb(jsonError(k401Unauthorized, "invalid token"));
    }

  private:
    static std::string secret()
    {
        const char *value = std::getenv("JWT_SECRET");
        if (!value || !*value)
            throw std::runtime_error("JWT_SECRET must be set");
        return value;
    }

    // verify() is const and keeps no per-call state, so one verifier serves
    // both IO threads.
    const jwt::verifier<jwt::default_clock, jwt::traits::kazuho_picojson> verifier_;
};

void registerAppMix()
{
    app().registerHandler(
        "/feed/",
        [](const HttpRequestPtr &req, Callback &&callback) {
            auto cb = std::make_shared<Callback>(std::move(callback));
            int64_t limit = 20;
            const auto &params = req->getParameters();
            auto it = params.find("limit");
            if (it != params.end() && !parseLimit(it->second, limit))
            {
                (*cb)(jsonError(k400BadRequest, "limit must be an integer from 1 to 50"));
                return;
            }
            auto db = app().getFastDbClient();
            db->execSqlAsync(
                "SELECT id, name, bio FROM app_user WHERE id = $1",
                [cb, db, limit](const orm::Result &users) {
                    if (users.empty())
                    {
                        (*cb)(jsonError(k404NotFound, "user not found"));
                        return;
                    }
                    Json::Value user;
                    user["id"] = users[0]["id"].as<int>();
                    user["name"] = users[0]["name"].as<std::string>();
                    user["bio"] = users[0]["bio"].as<std::string>();
                    db->execSqlAsync(
                        "SELECT id, title, body, created_at FROM post WHERE user_id = $1 "
                        "ORDER BY created_at DESC, id DESC LIMIT $2",
                        [cb, user](const orm::Result &rows) {
                            Json::Value posts(Json::arrayValue);
                            for (const auto &row : rows)
                            {
                                Json::Value post;
                                post["id"] = static_cast<Json::Int64>(row["id"].as<int64_t>());
                                post["title"] = row["title"].as<std::string>();
                                post["body"] = row["body"].as<std::string>();
                                post["created_at"] = isoUtc(row["created_at"].as<std::string>());
                                posts.append(std::move(post));
                            }
                            Json::Value body;
                            body["user"] = user;
                            body["count"] = posts.size();
                            body["posts"] = std::move(posts);
                            (*cb)(HttpResponse::newHttpJsonResponse(body));
                        },
                        onDbError(cb),
                        user["id"].asInt(),
                        limit);
                },
                onDbError(cb),
                userId(req));
        },
        {Get, "JwtFilter"});

    app().registerHandler(
        "/posts/{id}",
        [](const HttpRequestPtr &, Callback &&callback, const std::string &idText) {
            auto cb = std::make_shared<Callback>(std::move(callback));
            char *end = nullptr;
            const long long id = std::strtoll(idText.c_str(), &end, 10);
            if (idText.empty() || !end || *end != '\0' || id < 0)
            {
                (*cb)(jsonError(k404NotFound, "not found"));
                return;
            }
            app().getFastDbClient()->execSqlAsync(
                "SELECT id, user_id, title, body, created_at FROM post WHERE id = $1",
                [cb](const orm::Result &r) {
                    if (r.empty())
                    {
                        (*cb)(jsonError(k404NotFound, "not found"));
                        return;
                    }
                    (*cb)(HttpResponse::newHttpJsonResponse(postJson(r[0])));
                },
                onDbError(cb),
                static_cast<int64_t>(id));
        },
        {Get, "JwtFilter"});

    app().registerHandler(
        "/posts/",
        [](const HttpRequestPtr &req, Callback &&callback) {
            auto cb = std::make_shared<Callback>(std::move(callback));
            auto json = req->getJsonObject();
            // Hand-written checks: title 1-200 and body 1-5000 characters.
            if (!json || !(*json)["title"].isString() || !(*json)["body"].isString())
            {
                (*cb)(jsonError(k400BadRequest, "title and body must be strings"));
                return;
            }
            std::string title = (*json)["title"].asString();
            std::string body = (*json)["body"].asString();
            const size_t titleLength = utf8Length(title);
            const size_t bodyLength = utf8Length(body);
            if (titleLength < 1 || titleLength > 200 || bodyLength < 1 || bodyLength > 5000)
            {
                (*cb)(jsonError(k400BadRequest,
                                "title must be 1 to 200 and body 1 to 5000 characters"));
                return;
            }
            app().getFastDbClient()->execSqlAsync(
                "INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) "
                "RETURNING id, user_id, title, body, created_at",
                [cb](const orm::Result &r) {
                    auto resp = HttpResponse::newHttpJsonResponse(postJson(r[0]));
                    resp->setStatusCode(k201Created);
                    (*cb)(resp);
                },
                onDbError(cb),
                userId(req),
                std::move(title),
                std::move(body));
        },
        {Post, "JwtFilter"});
}
