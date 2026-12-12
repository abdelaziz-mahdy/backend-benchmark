const std = @import("std");
const httpz = @import("httpz");
const pg = @import("pg");
const appmix = @import("appmix.zig");
const JwtAuth = @import("JwtAuth.zig");

const migration = @embedFile("migration.sql");

const Note = struct {
    id: i32,
    title: []const u8,
    content: []const u8,
};

// Request body for POST /notes/. Like Go's json.Decoder into Note: missing,
// null and unknown fields are fine, a client-sent id is checked then ignored.
const NoteIn = struct {
    id: ?i64 = null,
    title: ?[]const u8 = null,
    content: ?[]const u8 = null,
};

// Shared by every http.zig thread-pool thread. pg.Pool is thread-safe; the
// only other state is the migration flag, an atomic.
const App = struct {
    pool: *pg.Pool,
    migrated: std.atomic.Value(bool) = .init(false),

    pub fn notFound(_: *App, _: *httpz.Request, res: *httpz.Response) !void {
        textError(res, 404, "404 page not found");
    }

    pub fn uncaughtError(_: *App, req: *httpz.Request, res: *httpz.Response, err: anyerror) void {
        std.log.warn("{s} {s}: {s}", .{ @tagName(req.method), req.url.path, @errorName(err) });
        // Drop anything a handler had already serialized before failing.
        res.buffer.writer.end = 0;
        textError(res, 500, @errorName(err));
    }
};

pub fn main(init: std.process.Init) !void {
    const allocator = init.gpa;
    const io = init.io;
    const env = init.environ_map;

    const db_port = try std.fmt.parseInt(u16, getenv(env, "DATABASE_PORT", "5432"), 10);
    const cpus = std.fmt.parseInt(u16, getenv(env, "BENCH_CPUS", "2"), 10) catch 2;

    const pool = try pg.Pool.init(io, allocator, .{
        .size = 20,
        // Connect on demand: Postgres may not be up yet. /health stays 503
        // until the migration has run, as in the Go backend.
        .connect_on_init_count = 0,
        .connect = .{
            .host = getenv(env, "DATABASE_HOST", "db"),
            .port = db_port,
        },
        .auth = .{
            .username = getenv(env, "DATABASE_USER", "postgres"),
            .password = getenv(env, "DATABASE_PASSWORD", "postgres"),
            .database = getenv(env, "DATABASE_NAME", "postgres"),
        },
    });
    defer pool.deinit();

    var app: App = .{ .pool = pool };

    var server = try httpz.Server(*App).init(io, allocator, .{
        .address = .all(8000),
        // One event-loop worker per assigned core (accept, parse, write).
        .workers = .{ .count = cpus },
        // Handlers run here and block on Postgres, so one thread per pool
        // connection: all 20 connections can be busy at once.
        .thread_pool = .{ .count = 20 },
    }, &app);
    defer server.deinit();

    var router = try server.router(.{});
    router.get("/health", health, .{});
    router.get("/no_db_endpoint/", noDb, .{});
    router.get("/notes/", listNotes, .{});
    router.post("/notes/", createNote, .{});
    router.get("/notes/:id", getNote, .{});

    // app_mix: only this group runs the JWT middleware.
    const jwt_secret = getenv(env, "JWT_SECRET", "");
    if (jwt_secret.len == 0) return error.MissingJwtSecret;
    const jwt_auth = try server.middleware(JwtAuth, .{ .io = io, .secret = jwt_secret });
    const app_handlers = appmix.Handlers(App);
    var app_routes = router.group("", .{ .middlewares = &.{jwt_auth} });
    app_routes.get("/feed/", app_handlers.feed, .{});
    app_routes.get("/posts/:id", app_handlers.getPost, .{});
    app_routes.post("/posts/", app_handlers.createPost, .{});

    std.log.info("Server running on port 8000", .{});
    try server.listen();
}

fn health(app: *App, _: *httpz.Request, res: *httpz.Response) !void {
    if (!app.migrated.load(.acquire)) {
        _ = app.pool.exec(migration, .{}) catch |err| {
            res.status = 503;
            res.content_type = .TEXT;
            res.body = try std.fmt.allocPrint(res.arena, "not ready: {s}\n", .{@errorName(err)});
            return;
        };
        app.migrated.store(true, .release);
    }
    res.content_type = .TEXT;
    res.body = "ok";
}

fn noDb(_: *App, _: *httpz.Request, res: *httpz.Response) !void {
    try res.json(.{ .message = "No db endpoint" }, .{});
}

fn listNotes(app: *App, req: *httpz.Request, res: *httpz.Response) !void {
    const query = try req.query();
    const limit = queryInt(query.get("limit"), 20);
    const offset = queryInt(query.get("offset"), 0);

    // pool.query releases the connection in result.deinit().
    var result = try app.pool.query(
        "SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2",
        .{ limit, offset },
    );
    defer result.deinit();
    // On an error mid-way, read the rest so the connection goes back clean.
    errdefer result.drain() catch {};

    var notes: std.ArrayList(Note) = .empty;
    try notes.ensureTotalCapacity(res.arena, @intCast(@min(limit, 100)));
    while (try result.next()) |row| {
        // Row values point into the connection's buffer: copy them out.
        try notes.append(res.arena, .{
            .id = try row.get(i32, 0),
            .title = try res.arena.dupe(u8, try row.get([]const u8, 1)),
            .content = try res.arena.dupe(u8, try row.get([]const u8, 2)),
        });
    }
    try res.json(notes.items, .{});
}

fn createNote(app: *App, req: *httpz.Request, res: *httpz.Response) !void {
    const body = req.body() orelse return textError(res, 400, "EOF");
    const parsed = std.json.parseFromSliceLeaky(?NoteIn, res.arena, body, .{
        .ignore_unknown_fields = true,
        .duplicate_field_behavior = .use_last,
    }) catch |err| return textError(res, 400, @errorName(err));
    const in = parsed orelse NoteIn{};
    const title = in.title orelse "";
    const content = in.content orelse "";

    // pool.row hands the connection back in closeRow().
    var row = (try app.pool.row(
        "INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id",
        .{ title, content },
    )) orelse return error.NoRowReturned;
    defer closeRow(&row);

    res.status = 201;
    try res.json(Note{ .id = try row.get(i32, 0), .title = title, .content = content }, .{});
}

fn getNote(app: *App, req: *httpz.Request, res: *httpz.Response) !void {
    // Go's route only matches /notes/{id:[0-9]+}; anything else is a 404.
    const raw = req.param("id") orelse return textError(res, 404, "404 page not found");
    if (!allDigits(raw)) return textError(res, 404, "404 page not found");
    // id is an int4 column, so a larger number cannot exist.
    const id = std.fmt.parseInt(i32, raw, 10) catch return textError(res, 404, "not found");

    var row = (try app.pool.row(
        "SELECT id, title, content FROM note WHERE id = $1",
        .{id},
    )) orelse return textError(res, 404, "not found");
    defer closeRow(&row);

    // res.json serializes now, while the row's values are still valid.
    try res.json(Note{
        .id = try row.get(i32, 0),
        .title = try row.get([]const u8, 1),
        .content = try row.get([]const u8, 2),
    }, .{});
}

/// Returns the row's connection to the pool. pg.zig's QueryRow.deinit()
/// skips the release when draining fails, which would leak a pool slot.
fn closeRow(row: *const pg.QueryRow) void {
    row.result.drain() catch {};
    row.result.deinit();
}

/// Go's queryInt: a non-negative integer, else the fallback.
fn queryInt(value: ?[]const u8, fallback: i64) i64 {
    const v = value orelse return fallback;
    const digits = if (v.len > 0 and (v[0] == '+' or v[0] == '-')) v[1..] else v;
    if (!allDigits(digits)) return fallback;
    const n = std.fmt.parseInt(i64, v, 10) catch return fallback;
    return if (n >= 0) n else fallback;
}

fn allDigits(s: []const u8) bool {
    if (s.len == 0) return false;
    for (s) |c| {
        if (c < '0' or c > '9') return false;
    }
    return true;
}

/// Like Go's http.Error: plain text, message plus newline.
fn textError(res: *httpz.Response, status: u16, msg: []const u8) void {
    res.status = status;
    res.content_type = .TEXT;
    res.body = std.fmt.allocPrint(res.arena, "{s}\n", .{msg}) catch msg;
}

fn getenv(env: *const std.process.Environ.Map, key: []const u8, fallback: []const u8) []const u8 {
    const v = env.get(key) orelse return fallback;
    return if (v.len > 0) v else fallback;
}
