// Hono app on Bun.serve; one worker process per CPU the benchmark assigns
// (BENCH_CPUS), each listening on port 8000 with SO_REUSEPORT so the kernel
// spreads connections across them. The primary creates the table once before
// forking, so workers never race on CREATE TABLE.
import cluster from 'node:cluster';
import fs from 'node:fs';
import pg from 'pg';

const workers = parseInt(process.env.BENCH_CPUS || '1', 10);

const dbConfig = {
  user: process.env.DATABASE_USER || 'postgres',
  host: process.env.DATABASE_HOST || 'db',
  database: process.env.DATABASE_NAME || 'postgres',
  password: process.env.DATABASE_PASSWORD || 'postgres',
  port: parseInt(process.env.DATABASE_PORT || '5432', 10),
};

if (cluster.isPrimary) {
  await migrate();
  if (workers > 1) {
    for (let i = 0; i < workers; i++) cluster.fork();
    cluster.on('exit', (worker, code) => {
      console.error(`worker ${worker.process.pid} exited with ${code}`);
      process.exit(1);
    });
  } else {
    await startWorker();
  }
} else {
  await startWorker();
}

// Create the table, retrying until the database accepts connections.
async function migrate() {
  const migration = fs.readFileSync(`${import.meta.dir}/migration.sql`).toString();
  for (;;) {
    const client = new pg.Client(dbConfig);
    try {
      await client.connect();
      await client.query(migration);
      await client.end();
      return;
    } catch (err) {
      console.error(`migration failed, retrying: ${err.message}`);
      await client.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

async function startWorker() {
  const { Hono } = await import('hono');
  const { HTTPException } = await import('hono/http-exception');
  const { jwt } = await import('hono/jwt');
  const { validator } = await import('hono/validator');

  // post.id is a bigint; node-postgres returns those as strings unless told
  // otherwise with its documented type parser hook. The ids fit a double.
  pg.types.setTypeParser(pg.types.builtins.INT8, (v) => parseInt(v, 10));

  const pool = new pg.Pool({ ...dbConfig, max: Math.max(1, Math.floor(20 / workers)) });

  const app = new Hono();

  const intParam = (value, fallback) => {
    const n = parseInt(value, 10);
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  };

  app.get('/health', async (c) => {
    try {
      await pool.query('SELECT 1 FROM note LIMIT 1');
      return c.text('ok');
    } catch (err) {
      return c.text(`not ready: ${err.message}`, 503);
    }
  });

  app.get('/no_db_endpoint/', (c) => c.json({ message: 'No db endpoint' }));

  app.get('/notes/', async (c) => {
    const result = await pool.query({
      name: 'list-notes',
      text: 'SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2',
      values: [intParam(c.req.query('limit'), 20), intParam(c.req.query('offset'), 0)],
    });
    return c.json(result.rows);
  });

  app.get('/notes/:id', async (c) => {
    const id = parseInt(c.req.param('id'), 10);
    if (!Number.isInteger(id)) return c.text('not found', 404);
    const result = await pool.query({
      name: 'get-note',
      text: 'SELECT id, title, content FROM note WHERE id = $1',
      values: [id],
    });
    if (result.rows.length === 0) return c.text('not found', 404);
    return c.json(result.rows[0]);
  });

  app.post('/notes/', async (c) => {
    const { title, content } = await c.req.json();
    const result = await pool.query({
      name: 'create-note',
      text: 'INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id, title, content',
      values: [title, content],
    });
    return c.json(result.rows[0], 201);
  });

  // ---- app_mix: a logged-in user's feed, posts and new posts. The tables and
  // data come from the benchmark's own init script (app_user, post). The login
  // check is Hono's built-in JWT middleware (HS256, signature and exp on every
  // request), put on these three routes only; hono/validator checks the limit
  // and the new post.
  const auth = jwt({ secret: process.env.JWT_SECRET || '', alg: 'HS256' });
  const userId = (c) => {
    const id = Number(c.get('jwtPayload').sub);
    if (!Number.isInteger(id)) throw new HTTPException(401, { message: 'invalid token' });
    return id;
  };

  const feedQuery = validator('query', (value, c) => {
    if (value.limit === undefined) return { limit: 20 };
    const limit = /^\d+$/.test(value.limit) ? parseInt(value.limit, 10) : 0;
    if (limit < 1 || limit > 50) return c.json({ error: 'limit must be an integer from 1 to 50' }, 400);
    return { limit };
  });
  const chars = (s) => [...s].length;
  const newPost = validator('json', (value, c) => {
    const { title, body } = value ?? {};
    if (
      typeof title !== 'string' ||
      typeof body !== 'string' ||
      chars(title) < 1 ||
      chars(title) > 200 ||
      chars(body) < 1 ||
      chars(body) > 5000
    ) {
      return c.json({ error: 'title (1-200 characters) and body (1-5000) are required' }, 400);
    }
    return { title, body };
  });

  app.get('/feed/', auth, feedQuery, async (c) => {
    const id = userId(c);
    const { limit } = c.req.valid('query');
    const users = await pool.query({
      name: 'app-user',
      text: 'SELECT id, name, bio FROM app_user WHERE id = $1',
      values: [id],
    });
    if (users.rows.length === 0) return c.json({ error: 'user not found' }, 404);
    const posts = await pool.query({
      name: 'app-feed',
      text: 'SELECT id, title, body, created_at FROM post WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
      values: [id, limit],
    });
    return c.json({ user: users.rows[0], posts: posts.rows, count: posts.rows.length });
  });

  app.get('/posts/:id{[0-9]+}', auth, async (c) => {
    userId(c);
    const result = await pool.query({
      name: 'app-post',
      text: 'SELECT id, user_id, title, body, created_at FROM post WHERE id = $1',
      values: [c.req.param('id')],
    });
    if (result.rows.length === 0) return c.json({ error: 'not found' }, 404);
    return c.json(result.rows[0]);
  });

  app.post('/posts/', auth, newPost, async (c) => {
    const id = userId(c);
    const { title, body } = c.req.valid('json');
    const result = await pool.query({
      name: 'app-create-post',
      text: 'INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, user_id, title, body, created_at',
      values: [id, title, body],
    });
    return c.json(result.rows[0], 201);
  });

  // HTTPException carries its own reply (the JWT middleware's 401s).
  app.onError((err, c) => (err instanceof HTTPException ? err.getResponse() : c.text(err.message, 500)));

  Bun.serve({ port: 8000, hostname: '0.0.0.0', reusePort: true, development: false, fetch: app.fetch });
  console.log(`worker ${process.pid} listening on 8000`);
}
