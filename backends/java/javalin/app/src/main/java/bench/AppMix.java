package bench;

import com.auth0.jwt.JWT;
import com.auth0.jwt.JWTVerifier;
import com.auth0.jwt.algorithms.Algorithm;
import com.auth0.jwt.exceptions.JWTVerificationException;
import com.fasterxml.jackson.annotation.JsonProperty;
import io.javalin.config.RoutesConfig;
import io.javalin.http.Context;
import io.javalin.http.UnauthorizedResponse;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The app_mix routes: a logged-in user's feed, posts and new posts. The tables
 * and data come from the benchmark's own init script (app_user, post).
 */
final class AppMix {

    record UserOut(int id, String name, String bio) {}

    record FeedPost(long id, String title, String body, @JsonProperty("created_at") Instant createdAt) {}

    record Feed(UserOut user, List<FeedPost> posts, int count) {}

    record Post(long id, @JsonProperty("user_id") int userId, String title, String body,
                @JsonProperty("created_at") Instant createdAt) {}

    record PostIn(String title, String body) {}

    private static final String USER_ID = "userId";

    private final DataSource ds;
    // JWTVerifier is immutable and thread-safe; it verifies every token anew.
    private final JWTVerifier verifier;

    AppMix(DataSource ds, String secret) {
        this.ds = ds;
        this.verifier = JWT.require(Algorithm.HMAC256(secret))
                .withClaimPresence("exp")
                .withClaimPresence("sub")
                .build();
    }

    /** Registers the routes; the JWT check is a beforeMatched handler on these paths only. */
    void register(RoutesConfig routes) {
        routes.beforeMatched("/feed/", this::authenticate);
        routes.beforeMatched("/posts/", this::authenticate);
        routes.beforeMatched("/posts/{id}", this::authenticate);
        routes.get("/feed/", this::feed);
        routes.get("/posts/{id}", this::get);
        routes.post("/posts/", this::create);
    }

    /** HS256 signature, alg and exp, checked by auth0 java-jwt on every request. */
    private void authenticate(Context ctx) {
        String header = ctx.header("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            throw new UnauthorizedResponse();
        }
        try {
            String sub = verifier.verify(header.substring("Bearer ".length())).getSubject();
            ctx.attribute(USER_ID, Integer.parseInt(sub));
        } catch (JWTVerificationException | NumberFormatException e) {
            throw new UnauthorizedResponse();
        }
    }

    private void feed(Context ctx) throws SQLException {
        // Javalin's validator answers 400 for a non-integer or out-of-range limit.
        int limit = ctx.queryParamAsClass("limit", Integer.class)
                .check(n -> n >= 1 && n <= 50, "limit must be an integer from 1 to 50")
                .getOrDefault(20);
        int userId = ctx.attribute(USER_ID);
        try (Connection c = ds.getConnection()) {
            UserOut user;
            try (PreparedStatement ps = c.prepareStatement("SELECT id, name, bio FROM app_user WHERE id = ?")) {
                ps.setInt(1, userId);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) {
                        ctx.status(404).json(Map.of("detail", "user not found"));
                        return;
                    }
                    user = new UserOut(rs.getInt(1), rs.getString(2), rs.getString(3));
                }
            }
            List<FeedPost> posts = new ArrayList<>(limit);
            try (PreparedStatement ps = c.prepareStatement(
                    "SELECT id, title, body, created_at FROM post WHERE user_id = ? "
                            + "ORDER BY created_at DESC, id DESC LIMIT ?")) {
                ps.setInt(1, user.id());
                ps.setInt(2, limit);
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        posts.add(new FeedPost(rs.getLong(1), rs.getString(2), rs.getString(3),
                                rs.getTimestamp(4).toInstant()));
                    }
                }
            }
            ctx.json(new Feed(user, posts, posts.size()));
        }
    }

    private void get(Context ctx) throws SQLException {
        long id;
        try {
            id = Long.parseLong(ctx.pathParam("id"));
        } catch (NumberFormatException e) {
            ctx.status(404).json(Map.of("detail", "Not found"));
            return;
        }
        try (Connection c = ds.getConnection();
             PreparedStatement ps = c.prepareStatement(
                     "SELECT id, user_id, title, body, created_at FROM post WHERE id = ?")) {
            ps.setLong(1, id);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    ctx.json(new Post(rs.getLong(1), rs.getInt(2), rs.getString(3), rs.getString(4),
                            rs.getTimestamp(5).toInstant()));
                } else {
                    ctx.status(404).json(Map.of("detail", "Not found"));
                }
            }
        }
    }

    private void create(Context ctx) throws SQLException {
        // Javalin's body validator answers 400 for bad JSON or a failed check.
        PostIn in = ctx.bodyValidator(PostIn.class)
                .check(p -> p != null && lengthIn(p.title(), 1, 200), "title must be 1 to 200 characters")
                .check(p -> p != null && lengthIn(p.body(), 1, 5000), "body must be 1 to 5000 characters")
                .get();
        int userId = ctx.attribute(USER_ID);
        try (Connection c = ds.getConnection();
             PreparedStatement ps = c.prepareStatement(
                     "INSERT INTO post (user_id, title, body) VALUES (?, ?, ?) RETURNING id, created_at")) {
            ps.setInt(1, userId);
            ps.setString(2, in.title());
            ps.setString(3, in.body());
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                ctx.status(201).json(new Post(rs.getLong(1), userId, in.title(), in.body(),
                        rs.getTimestamp(2).toInstant()));
            }
        }
    }

    /** Length in characters (code points), as the contract counts them. */
    private static boolean lengthIn(String s, int min, int max) {
        if (s == null) return false;
        int n = s.codePointCount(0, s.length());
        return n >= min && n <= max;
    }
}
