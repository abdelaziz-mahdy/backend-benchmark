import Foundation
import Hummingbird
import HummingbirdAuth
import JWTKit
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

// The request context carries app_mix's authenticated user id (nil elsewhere).
typealias AppContext = BasicAuthRequestContext<Int32>
let router = Router(context: AppContext.self)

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

// ---- app_mix: a logged-in user's feed, posts and new posts. The tables and
// data come from the benchmark's own init script (app_user, post). The login
// check is a HummingbirdAuth authenticator that verifies the HS256 bearer JWT
// with JWTKit (signature and exp) on every request; only the app_mix route
// group has it, so the notes routes never run it.

struct UserClaims: JWTPayload {
    var sub: SubjectClaim
    var exp: ExpirationClaim

    func verify(using algorithm: some JWTAlgorithm) async throws {
        try self.exp.verifyNotExpired()
    }
}

struct JWTAuthenticator: AuthenticatorMiddleware {
    typealias Context = AppContext
    let keys: JWTKeyCollection

    func authenticate(request: Request, context: Context) async throws -> Int32? {
        guard let token = request.headers.bearer?.token, !token.isEmpty,
              let claims = try? await keys.verify(token, as: UserClaims.self),
              let userID = Int32(claims.sub.value)
        else { throw HTTPError(.unauthorized, headers: [.wwwAuthenticate: "Bearer"]) }
        return userID
    }
}

struct AppUser: ResponseEncodable {
    let id: Int32
    let name: String
    let bio: String
}

struct FeedPost: ResponseEncodable {
    let id: Int
    let title: String
    let body: String
    let created_at: String
}

struct Feed: ResponseEncodable {
    let user: AppUser
    let posts: [FeedPost]
    let count: Int
}

struct Post: ResponseEncodable {
    let id: Int
    let user_id: Int32
    let title: String
    let body: String
    let created_at: String
}

struct NewPost: Decodable {
    let title: String
    let body: String
}

/// created_at as ISO 8601 in UTC.
func isoTime(_ date: Date) -> String { date.formatted(.iso8601) }

let jwtKeys = JWTKeyCollection()
await jwtKeys.add(hmac: HMACKey(from: env("JWT_SECRET", "")), digestAlgorithm: .sha256)

let appMix = router.group().add(middleware: JWTAuthenticator(keys: jwtKeys))

appMix.get("/feed/") { request, context -> Feed in
    let userID = try context.requireIdentity()
    var limit = 20
    if let raw = request.uri.queryParameters["limit"] {
        guard let n = Int(raw), (1...50).contains(n) else {
            throw HTTPError(.badRequest, message: "limit must be an integer from 1 to 50")
        }
        limit = n
    }
    var user: AppUser?
    let users = try await db.query("SELECT id, name, bio FROM app_user WHERE id = \(userID)", logger: logger)
    for try await (id, name, bio) in users.decode((Int32, String, String).self) {
        user = AppUser(id: id, name: name, bio: bio)
    }
    guard let user else { throw HTTPError(.notFound, message: "user not found") }
    let rows = try await db.query(
        "SELECT id, title, body, created_at FROM post WHERE user_id = \(user.id) ORDER BY created_at DESC, id DESC LIMIT \(limit)",
        logger: logger
    )
    var posts: [FeedPost] = []
    posts.reserveCapacity(limit)
    for try await (id, title, body, createdAt) in rows.decode((Int, String, String, Date).self) {
        posts.append(FeedPost(id: id, title: title, body: body, created_at: isoTime(createdAt)))
    }
    return Feed(user: user, posts: posts, count: posts.count)
}

appMix.get("/posts/:id") { _, context -> Post in
    _ = try context.requireIdentity()
    guard let id = context.parameters.get("id", as: Int.self) else { throw HTTPError(.notFound) }
    let rows = try await db.query(
        "SELECT id, user_id, title, body, created_at FROM post WHERE id = \(id)", logger: logger)
    for try await (id, userID, title, body, createdAt) in rows.decode((Int, Int32, String, String, Date).self) {
        return Post(id: id, user_id: userID, title: title, body: body, created_at: isoTime(createdAt))
    }
    throw HTTPError(.notFound)
}

appMix.post("/posts/") { request, context -> EditedResponse<Post> in
    let userID = try context.requireIdentity()
    let input = try await request.decode(as: NewPost.self, context: context)
    guard (1...200).contains(input.title.count), (1...5000).contains(input.body.count) else {
        throw HTTPError(.unprocessableContent, message: "title (1-200 characters) and body (1-5000) are required")
    }
    let rows = try await db.query(
        "INSERT INTO post (user_id, title, body) VALUES (\(userID), \(input.title), \(input.body)) RETURNING id, created_at",
        logger: logger
    )
    for try await (id, createdAt) in rows.decode((Int, Date).self) {
        let post = Post(id: id, user_id: userID, title: input.title, body: input.body, created_at: isoTime(createdAt))
        return EditedResponse(status: .created, response: post)
    }
    throw HTTPError(.internalServerError)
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
