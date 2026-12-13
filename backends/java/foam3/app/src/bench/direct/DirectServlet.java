package bench.direct;

import bench.app.AppServiceImpl;
import bench.app.Feed;
import bench.app.Post;
import bench.app.PostView;
import bench.notes.Note;
import bench.notes.NoteServiceImpl;
import foam.lang.FObject;
import foam.lang.ValidationException;
import foam.lang.X;
import foam.lang.XLocator;
import foam.lib.json.JSONParser;
import foam.lib.formatter.JSONFObjectFormatter;
import jakarta.servlet.ServletConfig;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.jose4j.jwa.AlgorithmConstraints;
import org.jose4j.jws.AlgorithmIdentifiers;
import org.jose4j.jwt.consumer.JwtConsumer;
import org.jose4j.jwt.consumer.JwtConsumerBuilder;
import org.jose4j.keys.HmacKey;

/**
 * The storage tab's "direct" FOAM3 variant: the benchmark's plain REST
 * routes (/notes/, /feed/, /posts/, /no_db_endpoint/) served straight from
 * the same service code and DAOs as the other variants (NoteServiceImpl,
 * AppServiceImpl, noteDAO, appUserDAO, postDAO: MDAO plus journal), the way
 * FOAM code running inside the server reaches its data. No NanoRouter, box
 * RPC envelope or session: it measures the store, not the RPC layer.
 *
 * Replies use FOAM's JSON formatter with the settings of its box RPC replies
 * (network-transient properties such as App_user.email left out), without
 * class names, as the other backends' replies have none.
 */
public class DirectServlet extends HttpServlet {
  protected X               x_;
  protected NoteServiceImpl notes_ = new NoteServiceImpl();
  protected AppServiceImpl  app_   = new AppServiceImpl();
  protected JwtConsumer     jwt_;

  protected static final ThreadLocal<JSONFObjectFormatter> FORMATTER = ThreadLocal.withInitial(() -> {
    JSONFObjectFormatter f = new JSONFObjectFormatter();
    f.setQuoteKeys(true);
    f.setOutputClassNames(false);
    f.setOutputDefaultValues(false);
    f.setPropertyPredicate(new foam.lib.NetworkPropertyPredicate());
    return f;
  });

  @Override
  public void init(ServletConfig config) throws ServletException {
    x_ = (X) config.getServletContext().getAttribute("X");
    String secret = System.getenv("JWT_SECRET");
    jwt_ = new JwtConsumerBuilder()
      .setRequireExpirationTime()
      .setRequireSubject()
      .setVerificationKey(new HmacKey(secret.getBytes(StandardCharsets.UTF_8)))
      .setJwsAlgorithmConstraints(AlgorithmConstraints.ConstraintType.PERMIT, AlgorithmIdentifiers.HMAC_SHA256)
      .build();
    super.init(config);
  }

  @Override
  protected void service(HttpServletRequest req, HttpServletResponse resp) throws IOException {
    // As NanoRouter does: transient property factories may look for it.
    XLocator.set(x_);
    try {
      route(req, resp);
    } catch ( ValidationException e ) {
      error(resp, HttpServletResponse.SC_BAD_REQUEST, e.getMessage());
    } finally {
      XLocator.set(null);
    }
  }

  protected void route(HttpServletRequest req, HttpServletResponse resp) throws IOException {
    String  path = req.getRequestURI();
    boolean get  = "GET".equals(req.getMethod());
    boolean post = "POST".equals(req.getMethod());

    if ( get && path.equals("/no_db_endpoint/") ) {
      write(resp, 200, "{\"message\":\"" + notes_.noDb(x_) + "\"}");
    } else if ( path.equals("/notes/") && post ) {
      Note in = (Note) parse(req, Note.class);
      if ( in == null ) { error(resp, 400, "invalid note"); return; }
      reply(resp, 201, notes_.createNote(x_, in));
    } else if ( path.equals("/notes/") && get ) {
      Note[] page = notes_.getNotes(x_, param(req, "limit", 20), param(req, "offset", 0));
      writeArray(resp, page);
    } else if ( path.startsWith("/notes/") && get ) {
      Long id = id(path, "/notes/");
      Note n = id == null ? null : notes_.getNote(x_, id);
      if ( n == null ) error(resp, 404, "not found"); else reply(resp, 200, n);
    } else if ( path.equals("/feed/") || path.startsWith("/posts/") ) {
      Integer user = user(req);
      if ( user == null ) { resp.setStatus(401); return; }
      X x = x_.put("benchUserId", user);
      if ( path.equals("/feed/") && get ) {
        Feed feed = app_.feed(x, param(req, "limit", 20));
        reply(resp, 200, feed);
      } else if ( path.equals("/posts/") && post ) {
        Post in = (Post) parse(req, Post.class);
        if ( in == null ) { error(resp, 400, "invalid post"); return; }
        reply(resp, 201, app_.createPost(x, in));
      } else if ( get ) {
        Long id = id(path, "/posts/");
        PostView p = id == null ? null : app_.getPost(x, id);
        if ( p == null ) error(resp, 404, "not found"); else reply(resp, 200, p);
      } else {
        error(resp, 405, "method not allowed");
      }
    } else {
      error(resp, 404, "not found");
    }
  }

  /** The user id from a valid bearer token, or null. */
  protected Integer user(HttpServletRequest req) {
    String header = req.getHeader("Authorization");
    if ( header == null || ! header.startsWith("Bearer ") ) return null;
    try {
      return Integer.valueOf(jwt_.processToClaims(header.substring(7)).getSubject());
    } catch ( Exception e ) {
      return null;
    }
  }

  protected FObject parse(HttpServletRequest req, Class cls) throws IOException {
    String body = new String(req.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
    return x_.create(JSONParser.class).parseString(body, cls);
  }

  protected static long param(HttpServletRequest req, String name, long fallback) {
    String v = req.getParameter(name);
    if ( v == null ) return fallback;
    try { return Long.parseLong(v); } catch ( NumberFormatException e ) { throw new ValidationException(name + " must be an integer"); }
  }

  protected static Long id(String path, String prefix) {
    try { return Long.valueOf(path.substring(prefix.length())); } catch ( NumberFormatException e ) { return null; }
  }

  protected void reply(HttpServletResponse resp, int status, FObject o) throws IOException {
    JSONFObjectFormatter f = FORMATTER.get();
    f.reset();
    f.output(o);
    write(resp, status, f.builder().toString());
  }

  protected void writeArray(HttpServletResponse resp, FObject[] arr) throws IOException {
    JSONFObjectFormatter f = FORMATTER.get();
    f.reset();
    f.output((Object[]) arr);
    write(resp, 200, f.builder().toString());
  }

  protected static void error(HttpServletResponse resp, int status, String msg) throws IOException {
    write(resp, status, "{\"error\":\"" + msg.replace("\"", "'") + "\"}");
  }

  protected static void write(HttpServletResponse resp, int status, String json) throws IOException {
    byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
    resp.setStatus(status);
    resp.setContentType("application/json");
    resp.setContentLength(bytes.length);
    resp.getOutputStream().write(bytes);
  }
}
