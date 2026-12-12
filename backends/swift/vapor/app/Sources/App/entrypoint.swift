import Fluent
import FluentPostgresDriver
import JWT
import Logging
import NIOPosix
import Vapor

@main
enum Entrypoint {
    static func main() async throws {
        var env = try Environment.detect()
        try LoggingSystem.bootstrap(from: &env)

        // The container is pinned to BENCH_CPUS cores, but System.coreCount may
        // see every host core: size the event loop group explicitly.
        let cpus = max(1, Environment.get("BENCH_CPUS").flatMap(Int.init) ?? 2)
        let eventLoopGroup = MultiThreadedEventLoopGroup(numberOfThreads: cpus)
        let app = try await Application.make(env, .shared(eventLoopGroup))
        do {
            try await configure(app)
            // Create the table before serving.
            try await app.autoMigrate()
            try await app.execute()
        } catch {
            app.logger.report(error: error)
            try? await app.asyncShutdown()
            try? await eventLoopGroup.shutdownGracefully()
            throw error
        }
        try await app.asyncShutdown()
        try await eventLoopGroup.shutdownGracefully()
    }
}

func configure(_ app: Application) async throws {
    app.http.server.configuration.hostname = "0.0.0.0"
    app.http.server.configuration.port = 8000

    let config = SQLPostgresConfiguration(
        hostname: Environment.get("DATABASE_HOST") ?? "db",
        port: Environment.get("DATABASE_PORT").flatMap(Int.init) ?? 5432,
        username: Environment.get("DATABASE_USER") ?? "postgres",
        password: Environment.get("DATABASE_PASSWORD") ?? "postgres",
        database: Environment.get("DATABASE_NAME") ?? "postgres",
        tls: .disable
    )
    // Fluent keeps one pool per event loop: 2 loops x 10 = 20 connections.
    app.databases.use(.postgres(configuration: config, maxConnectionsPerEventLoop: 10), as: .psql)
    app.migrations.add(CreateNote())

    // app_mix's login tokens: HS256 with the benchmark's secret.
    await app.jwt.keys.add(hmac: HMACKey(from: Environment.get("JWT_SECRET") ?? ""), digestAlgorithm: .sha256)

    try routes(app)
}
