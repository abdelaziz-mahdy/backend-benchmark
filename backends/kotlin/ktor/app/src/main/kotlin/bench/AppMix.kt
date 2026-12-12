package bench

import com.auth0.jwt.JWT
import com.auth0.jwt.algorithms.Algorithm
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.auth.Authentication
import io.ktor.server.auth.authenticate
import io.ktor.server.auth.jwt.JWTPrincipal
import io.ktor.server.auth.jwt.jwt
import io.ktor.server.auth.principal
import io.ktor.server.plugins.requestvalidation.RequestValidation
import io.ktor.server.plugins.requestvalidation.RequestValidationException
import io.ktor.server.plugins.requestvalidation.ValidationResult
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingCall
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import javax.sql.DataSource

// The app_mix routes: a logged-in user's feed, posts and new posts. The tables
// and data come from the benchmark's own init script (app_user, post).

@Serializable
data class AppUser(val id: Int, val name: String, val bio: String)

@Serializable
data class FeedPost(
    val id: Long,
    val title: String,
    val body: String,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class Feed(val user: AppUser, val posts: List<FeedPost>, val count: Int)

@Serializable
data class Post(
    val id: Long,
    @SerialName("user_id") val userId: Int,
    val title: String,
    val body: String,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class PostIn(val title: String, val body: String)

@Serializable
data class AppError(val error: String)

private const val AUTH = "app-jwt"

private fun lengthIn(s: String, min: Int, max: Int): Boolean =
    s.codePointCount(0, s.length) in min..max

/** Installs the JWT provider; only routes inside authenticate(AUTH) use it. */
fun Application.installAppMixAuth(secret: String) {
    install(Authentication) {
        jwt(AUTH) {
            // auth0 java-jwt checks the HS256 signature, alg and exp on every call.
            verifier(
                JWT.require(Algorithm.HMAC256(secret))
                    .withClaimPresence("exp")
                    .withClaimPresence("sub")
                    .build()
            )
            validate { credential ->
                credential.payload.subject?.toIntOrNull()?.let { JWTPrincipal(credential.payload) }
            }
        }
    }
}

private fun RoutingCall.userId(): Int = principal<JWTPrincipal>()!!.payload.subject.toInt()

/** ISO 8601 in UTC; kotlinx.serialization has no java.time serializer of its own. */
private fun java.sql.Timestamp.iso(): String = toInstant().toString()

fun Route.appMixRoutes(ds: DataSource) {
    authenticate(AUTH) {
        install(RequestValidation) {
            validate<PostIn> { p ->
                when {
                    !lengthIn(p.title, 1, 200) -> ValidationResult.Invalid("title must be 1 to 200 characters")
                    !lengthIn(p.body, 1, 5000) -> ValidationResult.Invalid("body must be 1 to 5000 characters")
                    else -> ValidationResult.Valid
                }
            }
        }

        get("/feed/") {
            val raw = call.request.queryParameters["limit"]
            val limit = if (raw == null) 20 else raw.toIntOrNull()
            if (limit == null || limit !in 1..50) {
                call.respond(HttpStatusCode.BadRequest, AppError("limit must be an integer from 1 to 50"))
                return@get
            }
            val userId = call.userId()
            val feed = withContext(Dispatchers.IO) {
                ds.connection.use { c ->
                    val user = c.prepareStatement("SELECT id, name, bio FROM app_user WHERE id = ?").use { ps ->
                        ps.setInt(1, userId)
                        ps.executeQuery().use { rs ->
                            if (rs.next()) AppUser(rs.getInt(1), rs.getString(2), rs.getString(3)) else null
                        }
                    } ?: return@withContext null
                    val posts = c.prepareStatement(
                        "SELECT id, title, body, created_at FROM post WHERE user_id = ? " +
                            "ORDER BY created_at DESC, id DESC LIMIT ?"
                    ).use { ps ->
                        ps.setInt(1, user.id)
                        ps.setInt(2, limit)
                        ps.executeQuery().use { rs ->
                            val out = ArrayList<FeedPost>(limit)
                            while (rs.next()) {
                                out.add(FeedPost(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).iso()))
                            }
                            out
                        }
                    }
                    Feed(user, posts, posts.size)
                }
            }
            if (feed == null) call.respond(HttpStatusCode.NotFound, AppError("user not found")) else call.respond(feed)
        }

        get("/posts/{id}") {
            val id = call.parameters["id"]?.toLongOrNull()
            if (id == null) {
                call.respond(HttpStatusCode.NotFound, AppError("not found"))
                return@get
            }
            val post = withContext(Dispatchers.IO) {
                ds.connection.use { c ->
                    c.prepareStatement("SELECT id, user_id, title, body, created_at FROM post WHERE id = ?").use { ps ->
                        ps.setLong(1, id)
                        ps.executeQuery().use { rs ->
                            if (rs.next()) {
                                Post(rs.getLong(1), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getTimestamp(5).iso())
                            } else {
                                null
                            }
                        }
                    }
                }
            }
            if (post == null) call.respond(HttpStatusCode.NotFound, AppError("not found")) else call.respond(post)
        }

        post("/posts/") {
            // RequestValidation runs inside receive; a bad body shape is a 400 from Ktor itself.
            val input = try {
                call.receive<PostIn>()
            } catch (e: RequestValidationException) {
                call.respond(HttpStatusCode.BadRequest, AppError(e.reasons.joinToString()))
                return@post
            }
            val userId = call.userId()
            val post = withContext(Dispatchers.IO) {
                ds.connection.use { c ->
                    c.prepareStatement("INSERT INTO post (user_id, title, body) VALUES (?, ?, ?) RETURNING id, created_at")
                        .use { ps ->
                            ps.setInt(1, userId)
                            ps.setString(2, input.title)
                            ps.setString(3, input.body)
                            ps.executeQuery().use { rs ->
                                rs.next()
                                Post(rs.getLong(1), userId, input.title, input.body, rs.getTimestamp(2).iso())
                            }
                        }
                }
            }
            call.respond(HttpStatusCode.Created, post)
        }
    }
}
