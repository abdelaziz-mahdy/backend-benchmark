//! The app_mix routes: a logged-in user's feed, posts and new posts. The
//! tables and data come from the benchmark's own init script (app_user, post).
//! Generic over the server's handler type so this file needs nothing from
//! main.zig; the handler only has to carry a `pool: *pg.Pool`.
const std = @import("std");
const httpz = @import("httpz");
const pg = @import("pg");
const JwtAuth = @import("JwtAuth.zig");

const AppUser = struct {
    id: i32,
    name: []const u8,
    bio: []const u8,
};

const FeedPost = struct {
    id: i64,
    title: []const u8,
    body: []const u8,
    created_at: []const u8,
};

const Post = struct {
    id: i64,
    user_id: i32,
    title: []const u8,
    body: []const u8,
    created_at: []const u8,
};

// Request body for POST /posts/: unknown fields ignored, missing ones are 400.
const PostIn = struct {
    title: ?[]const u8 = null,
    body: ?[]const u8 = null,
};

pub fn Handlers(comptime App: type) type {
    return struct {
        pub fn feed(app: *App, req: *httpz.Request, res: *httpz.Response) !void {
            const query = try req.query();
            var limit: i64 = 20;
            if (query.get("limit")) |v| {
                limit = std.fmt.parseInt(i64, v, 10) catch
                    return jsonError(res, 400, "limit must be an integer from 1 to 50");
                if (limit < 1 or limit > 50) return jsonError(res, 400, "limit must be an integer from 1 to 50");
            }

            // pool.row hands the connection back in closeRow(); values point
            // into the connection's buffer, so copy them out first.
            const user: AppUser = blk: {
                var row = (try app.pool.row(
                    "SELECT id, name, bio FROM app_user WHERE id = $1",
                    .{JwtAuth.userId(req)},
                )) orelse return jsonError(res, 404, "user not found");
                defer closeRow(&row);
                break :blk .{
                    .id = try row.get(i32, 0),
                    .name = try res.arena.dupe(u8, try row.get([]const u8, 1)),
                    .bio = try res.arena.dupe(u8, try row.get([]const u8, 2)),
                };
            };

            // pool.query releases the connection in result.deinit().
            var result = try app.pool.query(
                "SELECT id, title, body, created_at FROM post WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2",
                .{ user.id, limit },
            );
            defer result.deinit();
            // On an error mid-way, read the rest so the connection goes back clean.
            errdefer result.drain() catch {};

            var posts: std.ArrayList(FeedPost) = .empty;
            try posts.ensureTotalCapacity(res.arena, @intCast(limit));
            while (try result.next()) |row| {
                try posts.append(res.arena, .{
                    .id = try row.get(i64, 0),
                    .title = try res.arena.dupe(u8, try row.get([]const u8, 1)),
                    .body = try res.arena.dupe(u8, try row.get([]const u8, 2)),
                    .created_at = try isoTime(res.arena, try row.get(i64, 3)),
                });
            }
            try res.json(.{ .user = user, .posts = posts.items, .count = posts.items.len }, .{});
        }

        pub fn getPost(app: *App, req: *httpz.Request, res: *httpz.Response) !void {
            const raw = req.param("id") orelse return jsonError(res, 404, "not found");
            if (!allDigits(raw)) return jsonError(res, 404, "not found");
            const id = std.fmt.parseInt(i64, raw, 10) catch return jsonError(res, 404, "not found");

            var row = (try app.pool.row(
                "SELECT id, user_id, title, body, created_at FROM post WHERE id = $1",
                .{id},
            )) orelse return jsonError(res, 404, "not found");
            defer closeRow(&row);

            // res.json serializes now, while the row's values are still valid.
            try res.json(Post{
                .id = try row.get(i64, 0),
                .user_id = try row.get(i32, 1),
                .title = try row.get([]const u8, 2),
                .body = try row.get([]const u8, 3),
                .created_at = try isoTime(res.arena, try row.get(i64, 4)),
            }, .{});
        }

        pub fn createPost(app: *App, req: *httpz.Request, res: *httpz.Response) !void {
            const body = req.body() orelse return jsonError(res, 400, "missing body");
            const in = std.json.parseFromSliceLeaky(PostIn, res.arena, body, .{
                .ignore_unknown_fields = true,
            }) catch |err| return jsonError(res, 400, @errorName(err));
            // Hand-written checks: title 1-200 and body 1-5000 characters.
            const title = in.title orelse return jsonError(res, 400, "title is required");
            const text = in.body orelse return jsonError(res, 400, "body is required");
            if (!lengthIn(title, 1, 200)) return jsonError(res, 400, "title must be 1 to 200 characters");
            if (!lengthIn(text, 1, 5000)) return jsonError(res, 400, "body must be 1 to 5000 characters");

            const user_id = JwtAuth.userId(req);
            var row = (try app.pool.row(
                "INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, created_at",
                .{ user_id, title, text },
            )) orelse return error.NoRowReturned;
            defer closeRow(&row);

            res.status = 201;
            try res.json(Post{
                .id = try row.get(i64, 0),
                .user_id = user_id,
                .title = title,
                .body = text,
                .created_at = try isoTime(res.arena, try row.get(i64, 1)),
            }, .{});
        }
    };
}

/// Returns the row's connection to the pool, as main.zig's closeRow does.
fn closeRow(row: *const pg.QueryRow) void {
    row.result.drain() catch {};
    row.result.deinit();
}

fn jsonError(res: *httpz.Response, status: u16, msg: []const u8) !void {
    res.status = status;
    try res.json(.{ .@"error" = msg }, .{});
}

fn lengthIn(s: []const u8, min: usize, max: usize) bool {
    const n = std.unicode.utf8CountCodepoints(s) catch return false;
    return n >= min and n <= max;
}

fn allDigits(s: []const u8) bool {
    if (s.len == 0) return false;
    for (s) |c| {
        if (c < '0' or c > '9') return false;
    }
    return true;
}

/// A timestamptz read as microseconds since the Unix epoch, as ISO 8601 UTC.
fn isoTime(arena: std.mem.Allocator, micros: i64) ![]const u8 {
    const secs = @divFloor(micros, 1_000_000);
    const frac: u64 = @intCast(@mod(micros, 1_000_000));
    const es: std.time.epoch.EpochSeconds = .{ .secs = @intCast(secs) };
    const year_day = es.getEpochDay().calculateYearDay();
    const month_day = year_day.calculateMonthDay();
    const day = es.getDaySeconds();
    return std.fmt.allocPrint(arena, "{d:0>4}-{d:0>2}-{d:0>2}T{d:0>2}:{d:0>2}:{d:0>2}.{d:0>6}Z", .{
        year_day.year,
        month_day.month.numeric(),
        month_day.day_index + 1,
        day.getHoursIntoDay(),
        day.getMinutesIntoHour(),
        day.getSecondsIntoMinute(),
        frac,
    });
}
