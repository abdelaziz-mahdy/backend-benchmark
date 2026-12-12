// Fastify app; one worker process per CPU the benchmark assigns (BENCH_CPUS),
// the usual way to run Node on more than one core in production.
// The primary creates the table once before forking, so workers never race
// on CREATE TABLE.
const cluster = require('node:cluster');
const fs = require('node:fs');

const workers = parseInt(process.env.BENCH_CPUS || '1', 10);

const dbConfig = {
  user: process.env.DATABASE_USER || 'postgres',
  host: process.env.DATABASE_HOST || 'db',
  database: process.env.DATABASE_NAME || 'postgres',
  password: process.env.DATABASE_PASSWORD || 'postgres',
  port: parseInt(process.env.DATABASE_PORT || '5432', 10),
};

if (cluster.isPrimary) {
  migrate().then(() => {
    if (workers > 1) {
      for (let i = 0; i < workers; i++) cluster.fork();
      cluster.on('exit', (worker, code) => {
        console.error(`worker ${worker.process.pid} exited with ${code}`);
        process.exit(1);
      });
    } else {
      startWorker();
    }
  });
} else {
  startWorker();
}

// Create the table, retrying until the database accepts connections.
async function migrate() {
  const { Client } = require('pg');
  const migration = fs.readFileSync(`${__dirname}/migration.sql`).toString();
  for (;;) {
    const client = new Client(dbConfig);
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

function startWorker() {
  const Fastify = require('fastify');
  const { Pool } = require('pg');

  const pool = new Pool({ ...dbConfig, max: Math.max(1, Math.floor(20 / workers)) });

  const app = Fastify({ logger: false });

  const note = {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      title: { type: 'string' },
      content: { type: 'string' },
    },
  };

  const intParam = (value, fallback) => {
    const n = parseInt(value, 10);
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  };

  app.get('/health', async (req, reply) => {
    try {
      await pool.query('SELECT 1 FROM note LIMIT 1');
      return 'ok';
    } catch (err) {
      return reply.code(503).send(`not ready: ${err.message}`);
    }
  });

  app.get(
    '/no_db_endpoint/',
    { schema: { response: { 200: { type: 'object', properties: { message: { type: 'string' } } } } } },
    async () => ({ message: 'No db endpoint' }),
  );

  app.get('/notes/', { schema: { response: { 200: { type: 'array', items: note } } } }, async (req) => {
    const result = await pool.query({
      name: 'list-notes',
      text: 'SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2',
      values: [intParam(req.query.limit, 20), intParam(req.query.offset, 0)],
    });
    return result.rows;
  });

  app.get('/notes/:id', { schema: { response: { 200: note } } }, async (req, reply) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return reply.code(404).send('not found');
    const result = await pool.query({
      name: 'get-note',
      text: 'SELECT id, title, content FROM note WHERE id = $1',
      values: [id],
    });
    if (result.rows.length === 0) return reply.code(404).send('not found');
    return result.rows[0];
  });

  app.post('/notes/', { schema: { response: { 201: note } } }, async (req, reply) => {
    const { title, content } = req.body;
    const result = await pool.query({
      name: 'create-note',
      text: 'INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id, title, content',
      values: [title, content],
    });
    return reply.code(201).send(result.rows[0]);
  });

  // ---- app_mix: a logged-in user's feed, posts and new posts. The tables and
  // data come from the benchmark's own init script (app_user, post). The login
  // check is @fastify/jwt (HS256, signature and exp on every request, no
  // verified-token cache) in an onRequest hook on these three routes only.
  // JSON schemas validate the limit and the new post and serialize replies.
  app.register(require('@fastify/jwt'), {
    secret: process.env.JWT_SECRET || '',
    verify: { algorithms: ['HS256'], requiredClaims: ['exp'] },
  });

  const authenticate = async (req, reply) => {
    try {
      await req.jwtVerify();
    } catch (err) {
      return reply.code(401).send({ error: 'invalid or missing token' });
    }
    const userId = Number(req.user.sub);
    if (!Number.isInteger(userId)) return reply.code(401).send({ error: 'invalid token' });
    req.userId = userId;
  };

  const feedPost = {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      title: { type: 'string' },
      body: { type: 'string' },
      created_at: { type: 'string', format: 'date-time' },
    },
  };
  const post = {
    type: 'object',
    properties: { ...feedPost.properties, user_id: { type: 'integer' } },
  };
  const feedSchema = {
    querystring: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
    },
    response: {
      200: {
        type: 'object',
        properties: {
          user: {
            type: 'object',
            properties: { id: { type: 'integer' }, name: { type: 'string' }, bio: { type: 'string' } },
          },
          posts: { type: 'array', items: feedPost },
          count: { type: 'integer' },
        },
      },
    },
  };
  const postSchema = {
    params: { type: 'object', properties: { id: { type: 'integer' } } },
    response: { 200: post },
  };
  const createSchema = {
    body: {
      type: 'object',
      required: ['title', 'body'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        body: { type: 'string', minLength: 1, maxLength: 5000 },
      },
    },
    response: { 201: post },
  };

  app.get('/feed/', { onRequest: authenticate, schema: feedSchema }, async (req, reply) => {
    const users = await pool.query({
      name: 'app-user',
      text: 'SELECT id, name, bio FROM app_user WHERE id = $1',
      values: [req.userId],
    });
    if (users.rows.length === 0) return reply.code(404).send({ error: 'user not found' });
    const posts = await pool.query({
      name: 'app-feed',
      text: 'SELECT id, title, body, created_at FROM post WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
      values: [req.userId, req.query.limit],
    });
    return { user: users.rows[0], posts: posts.rows, count: posts.rows.length };
  });

  app.get('/posts/:id', { onRequest: authenticate, schema: postSchema }, async (req, reply) => {
    const result = await pool.query({
      name: 'app-post',
      text: 'SELECT id, user_id, title, body, created_at FROM post WHERE id = $1',
      values: [req.params.id],
    });
    if (result.rows.length === 0) return reply.code(404).send({ error: 'not found' });
    return result.rows[0];
  });

  app.post('/posts/', { onRequest: authenticate, schema: createSchema }, async (req, reply) => {
    const result = await pool.query({
      name: 'app-create-post',
      text: 'INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, user_id, title, body, created_at',
      values: [req.userId, req.body.title, req.body.body],
    });
    return reply.code(201).send(result.rows[0]);
  });

  app.listen({ port: 8000, host: '0.0.0.0' }).then(
    () => console.log(`worker ${process.pid} listening on 8000`),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
