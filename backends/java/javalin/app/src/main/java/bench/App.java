package bench;

import com.fasterxml.jackson.databind.SerializationFeature;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.json.JavalinJackson;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public final class App {

    record Note(long id, String title, String content) {}

    record NewNote(String title, String content) {}

    private static final Map<String, String> NO_DB = Map.of("message", "No db endpoint");

    private static final String CREATE_TABLE = """
            CREATE TABLE IF NOT EXISTS notes (
                id BIGSERIAL PRIMARY KEY,
                title TEXT NOT NULL,
                content TEXT NOT NULL
            )""";

    public static void main(String[] args) throws InterruptedException {
        HikariConfig hc = new HikariConfig();
        hc.setJdbcUrl("jdbc:postgresql://" + env("DATABASE_HOST", "db") + ":" + env("DATABASE_PORT", "5432")
                + "/" + env("DATABASE_NAME", "postgres"));
        hc.setUsername(env("DATABASE_USER", "postgres"));
        hc.setPassword(env("DATABASE_PASSWORD", "postgres"));
        hc.setMaximumPoolSize(20);
        hc.setMinimumIdle(20);
        // Do not fail the pool if the DB is not up yet; createTable retries below.
        hc.setInitializationFailTimeout(-1);
        HikariDataSource ds = new HikariDataSource(hc);

        createTable(ds);
        AppMix appMix = new AppMix(ds, System.getenv("JWT_SECRET"));

        Javalin.create(config -> {
            config.jetty.port = 8000;
            config.startup.showJavalinBanner = false;
            config.startup.showOldJavalinVersionWarning = false;
            // ISO 8601 strings for app_mix's created_at (Instant, via jackson-datatype-jsr310).
            config.jsonMapper(new JavalinJackson().updateMapper(
                    m -> m.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)));

            config.routes.get("/health", ctx -> health(ds, ctx));
            config.routes.get("/no_db_endpoint/", ctx -> ctx.json(NO_DB));
            config.routes.post("/notes/", ctx -> create(ds, ctx));
            config.routes.get("/notes/", ctx -> list(ds, ctx));
            config.routes.get("/notes/{id}", ctx -> get(ds, ctx));
            appMix.register(config.routes);
        }).start();
    }

    /** Creates the table once before serving; waits up to 60 s for the DB. */
    private static void createTable(DataSource ds) throws InterruptedException {
        SQLException last = null;
        for (int i = 0; i < 60; i++) {
            try (Connection c = ds.getConnection(); Statement st = c.createStatement()) {
                st.execute(CREATE_TABLE);
                return;
            } catch (SQLException e) {
                last = e;
                Thread.sleep(1000);
            }
        }
        throw new IllegalStateException("database not reachable", last);
    }

    private static void health(DataSource ds, Context ctx) {
        try (Connection c = ds.getConnection(); Statement st = c.createStatement()) {
            st.executeQuery("SELECT 1 FROM notes LIMIT 1").close();
            ctx.result("ok");
        } catch (SQLException e) {
            ctx.status(503).result("not ready");
        }
    }

    private static void create(DataSource ds, Context ctx) throws SQLException {
        NewNote in = ctx.bodyAsClass(NewNote.class);
        try (Connection c = ds.getConnection();
             PreparedStatement ps = c.prepareStatement("INSERT INTO notes (title, content) VALUES (?, ?) RETURNING id")) {
            ps.setString(1, in.title());
            ps.setString(2, in.content());
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                ctx.status(201).json(new Note(rs.getLong(1), in.title(), in.content()));
            }
        }
    }

    private static void list(DataSource ds, Context ctx) throws SQLException {
        int limit = Math.max(intParam(ctx, "limit", 20), 0);
        int offset = Math.max(intParam(ctx, "offset", 0), 0);
        List<Note> rows = new ArrayList<>(Math.min(limit, 100));
        try (Connection c = ds.getConnection();
             PreparedStatement ps = c.prepareStatement("SELECT id, title, content FROM notes ORDER BY id LIMIT ? OFFSET ?")) {
            ps.setInt(1, limit);
            ps.setInt(2, offset);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    rows.add(new Note(rs.getLong(1), rs.getString(2), rs.getString(3)));
                }
            }
        }
        ctx.json(rows);
    }

    private static void get(DataSource ds, Context ctx) throws SQLException {
        long id;
        try {
            id = Long.parseLong(ctx.pathParam("id"));
        } catch (NumberFormatException e) {
            ctx.status(404).json(Map.of("detail", "Not found"));
            return;
        }
        try (Connection c = ds.getConnection();
             PreparedStatement ps = c.prepareStatement("SELECT id, title, content FROM notes WHERE id = ?")) {
            ps.setLong(1, id);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    ctx.json(new Note(rs.getLong(1), rs.getString(2), rs.getString(3)));
                } else {
                    ctx.status(404).json(Map.of("detail", "Not found"));
                }
            }
        }
    }

    private static int intParam(Context ctx, String name, int fallback) {
        String v = ctx.queryParam(name);
        if (v == null || v.isEmpty()) return fallback;
        try {
            return Integer.parseInt(v);
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static String env(String key, String fallback) {
        String v = System.getenv(key);
        return v == null || v.isEmpty() ? fallback : v;
    }
}
