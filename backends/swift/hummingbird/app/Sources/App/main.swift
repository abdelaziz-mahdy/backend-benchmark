import Foundation
import Hummingbird
import Logging
import NIOCore
import NIOPosix
import PostgresNIO

struct NewNote: Decodable {
    let title: String
    let content: String
}

struct Note: ResponseEncodable {
    let id: Int32
    let title: String
    let content: String
}

struct Message: ResponseEncodable {
    let message: String
}

func env(_ key: String, _ fallback: String) -> String {
    guard let value = ProcessInfo.processInfo.environment[key], !value.isEmpty else { return fallback }
    return value
}

// The container is pinned to BENCH_CPUS cores, but System.coreCount may see
// every host core: size the event loop group explicitly.
let cpus = max(1, Int(env("BENCH_CPUS", "2")) ?? 2)
let eventLoopGroup = MultiThreadedEventLoopGroup(numberOfThreads: cpus)

var logger = Logger(label: "hummingbird")
logger.logLevel = .warning

var dbConfig = PostgresClient.Configuration(
    host: env("DATABASE_HOST", "db"),
    port: Int(env("DATABASE_PORT", "5432")) ?? 5432,
    username: env("DATABASE_USER", "postgres"),
    password: env("DATABASE_PASSWORD", "postgres"),
    database: env("DATABASE_NAME", "postgres"),
    tls: .disable
)
dbConfig.options.maximumConnections = 20
let db = PostgresClient(configuration: dbConfig, eventLoopGroup: eventLoopGroup, backgroundLogger: logger)

let router = Router()

router.get("/health") { _, _ -> HTTPResponse.Status in
    _ = try await db.query("SELECT 1 FROM notes LIMIT 1", logger: logger)
    return .ok
}

router.get("/no_db_endpoint/") { _, _ in
    Message(message: "No db endpoint")
}

router.post("/notes/") { request, context -> EditedResponse<Note> in
    let input = try await request.decode(as: NewNote.self, context: context)
    let rows = try await db.query(
        "INSERT INTO notes (title, content) VALUES (\(input.title), \(input.content)) RETURNING id, title, content",
        logger: logger
    )
    for try await (id, title, content) in rows.decode((Int32, String, String).self) {
        return EditedResponse(status: .created, response: Note(id: id, title: title, content: content))
    }
    throw HTTPError(.internalServerError)
}

router.get("/notes/") { request, _ -> [Note] in
    let limit = max(0, request.uri.queryParameters.get("limit", as: Int.self) ?? 20)
    let offset = max(0, request.uri.queryParameters.get("offset", as: Int.self) ?? 0)
    let rows = try await db.query(
        "SELECT id, title, content FROM notes ORDER BY id LIMIT \(limit) OFFSET \(offset)",
        logger: logger
    )
    var notes: [Note] = []
    notes.reserveCapacity(limit)
    for try await (id, title, content) in rows.decode((Int32, String, String).self) {
        notes.append(Note(id: id, title: title, content: content))
    }
    return notes
}

router.get("/notes/:id") { _, context -> Note in
    guard let id = context.parameters.get("id", as: Int32.self) else { throw HTTPError(.notFound) }
    let rows = try await db.query("SELECT id, title, content FROM notes WHERE id = \(id)", logger: logger)
    for try await (id, title, content) in rows.decode((Int32, String, String).self) {
        return Note(id: id, title: title, content: content)
    }
    throw HTTPError(.notFound)
}

var app = Application(
    router: router,
    configuration: .init(address: .hostname("0.0.0.0", port: 8000)),
    eventLoopGroupProvider: .shared(eventLoopGroup),
    logger: logger
)
app.addServices(db)
// Create the table once, before the server accepts connections.
app.beforeServerStarts {
    try await db.query(
        "CREATE TABLE IF NOT EXISTS notes (id SERIAL PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL)",
        logger: logger
    )
}
try await app.runService()
