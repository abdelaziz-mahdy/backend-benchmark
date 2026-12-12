//! http.zig middleware for the app_mix routes: checks the HS256 bearer token
//! (signature with zig-jwt, then exp) on every request and stores the token's
//! user id for the action. Only the app_mix route group uses it.
const std = @import("std");
const httpz = @import("httpz");
const jwt = @import("zig-jwt");

const JwtAuth = @This();

io: std.Io,
secret: []const u8,

pub const Config = struct {
    io: std.Io,
    secret: []const u8,
};

pub fn init(config: Config) !JwtAuth {
    return .{ .io = config.io, .secret = config.secret };
}

const user_key = "jwt_user";

pub fn execute(self: *const JwtAuth, req: *httpz.Request, res: *httpz.Response, executor: anytype) !void {
    const id = self.check(req) orelse {
        res.status = 401;
        return res.json(.{ .@"error" = "invalid token" }, .{});
    };
    const slot = try req.arena.create(i32);
    slot.* = id;
    try req.middlewares.put(user_key, slot);
    return executor.next();
}

/// The user id of a valid token, or null for a missing, malformed, wrongly
/// signed or expired one. Everything is allocated in the request's arena.
fn check(self: *const JwtAuth, req: *httpz.Request) ?i32 {
    const auth = req.header("authorization") orelse return null;
    if (!std.mem.startsWith(u8, auth, "Bearer ")) return null;
    const raw = auth["Bearer ".len..];
    if (raw.len == 0) return null;

    // parse checks the header's alg is HS256 and verifies the signature.
    var method = jwt.SigningMethodHS256.init(req.arena);
    var token = method.parse(raw, self.secret) catch return null;
    defer token.deinit();

    var validator = jwt.Validator.init(req.arena, &token) catch return null;
    defer validator.deinit();
    // isExpired is false when there is no exp at all; the contract needs one.
    if (validator.claims.getExpirationTime() == null) return null;
    const now = std.Io.Timestamp.now(self.io, .real).toSeconds();
    if (validator.isExpired(now)) return null;

    const sub = validator.claims.getSubject() orelse return null;
    return std.fmt.parseInt(i32, sub, 10) catch null;
}

/// The checked user id; only valid in an action behind this middleware.
pub fn userId(req: *httpz.Request) i32 {
    const slot: *i32 = @ptrCast(@alignCast(req.middlewares.get(user_key).?));
    return slot.*;
}
