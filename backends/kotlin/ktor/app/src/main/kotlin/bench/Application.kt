package bench

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.DefaultJson
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.install
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.sql.SQLException
import javax.sql.DataSource

@Serializable
data class Note(val id: Long, val title: String, val content: String)

@Serializable
data class NewNote(val title: String, val content: String)

@Serializable
data class Message(val message: String)

private val NO_DB = Message("No db endpoint")

private const val CREATE_TABLE = """
    CREATE TABLE IF NOT EXISTS notes (
        id BIGSERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL
    )"""

private fun env(key: String, fallback: String): String =
    System.getenv(key)?.takeIf { it.isNotEmpty() } ?: fallback

/** Creates the table once before serving; waits up to 60 s for the DB. */
private fun createTable(ds: DataSource) {
    var last: SQLException? = null
    repeat(60) {
        try {
            ds.connection.use { c -> c.createStatement().use { it.execute(CREATE_TABLE) } }
            return
        } catch (e: SQLException) {
            last = e
            Thread.sleep(1000)
        }
    }
    throw IllegalStateException("database not reachable", last)
}

fun main() {
    val ds = HikariDataSource(HikariConfig().apply {
        jdbcUrl = "jdbc:postgresql://${env("DATABASE_HOST", "db")}:${env("DATABASE_PORT", "5432")}/${env("DATABASE_NAME", "postgres")}"
        username = env("DATABASE_USER", "postgres")
        password = env("DATABASE_PASSWORD", "postgres")
        maximumPoolSize = 20
        minimumIdle = 20
        // Do not fail the pool if the DB is not up yet; createTable retries.
        initializationFailTimeout = -1
    })
    createTable(ds)
    val jwtSecret = System.getenv("JWT_SECRET")?.takeIf { it.isNotEmpty() }
        ?: error("JWT_SECRET must be set")

    embeddedServer(Netty, port = 8000, host = "0.0.0.0") {
        // Unknown JSON fields are ignored, as the app_mix contract asks.
        install(ContentNegotiation) { json(Json(DefaultJson) { ignoreUnknownKeys = true }) }
        installAppMixAuth(jwtSecret)

        routing {
            get("/health") {
                val ok = withContext(Dispatchers.IO) {
                    try {
                        ds.connection.use { c ->
                            c.createStatement().use { it.executeQuery("SELECT 1 FROM notes LIMIT 1").close() }
                        }
                        true
                    } catch (e: SQLException) {
                        false
                    }
                }
                if (ok) call.respondText("ok") else call.respondText("not ready", status = HttpStatusCode.ServiceUnavailable)
            }

            get("/no_db_endpoint/") { call.respond(NO_DB) }

            post("/notes/") {
                val input = call.receive<NewNote>()
                val note = withContext(Dispatchers.IO) {
                    ds.connection.use { c ->
                        c.prepareStatement("INSERT INTO notes (title, content) VALUES (?, ?) RETURNING id").use { ps ->
                            ps.setString(1, input.title)
                            ps.setString(2, input.content)
                            ps.executeQuery().use { rs ->
                                rs.next()
                                Note(rs.getLong(1), input.title, input.content)
                            }
                        }
                    }
                }
                call.respond(HttpStatusCode.Created, note)
            }

            get("/notes/") {
                val limit = (call.request.queryParameters["limit"]?.toIntOrNull() ?: 20).coerceAtLeast(0)
                val offset = (call.request.queryParameters["offset"]?.toIntOrNull() ?: 0).coerceAtLeast(0)
                val rows = withContext(Dispatchers.IO) {
                    ds.connection.use { c ->
                        c.prepareStatement("SELECT id, title, content FROM notes ORDER BY id LIMIT ? OFFSET ?").use { ps ->
                            ps.setInt(1, limit)
                            ps.setInt(2, offset)
                            ps.executeQuery().use { rs ->
                                val out = ArrayList<Note>(minOf(limit, 100))
                                while (rs.next()) out.add(Note(rs.getLong(1), rs.getString(2), rs.getString(3)))
                                out
                            }
                        }
                    }
                }
                call.respond(rows)
            }

            get("/notes/{id}") {
                val id = call.parameters["id"]?.toLongOrNull()
                if (id == null) {
                    call.respond(HttpStatusCode.NotFound, Message("Not found"))
                    return@get
                }
                val note = withContext(Dispatchers.IO) {
                    ds.connection.use { c ->
                        c.prepareStatement("SELECT id, title, content FROM notes WHERE id = ?").use { ps ->
                            ps.setLong(1, id)
                            ps.executeQuery().use { rs ->
                                if (rs.next()) Note(rs.getLong(1), rs.getString(2), rs.getString(3)) else null
                            }
                        }
                    }
                }
                if (note == null) call.respond(HttpStatusCode.NotFound, Message("Not found")) else call.respond(note)
            }

            appMixRoutes(ds)
        }
    }.start(wait = true)
}
