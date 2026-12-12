// Express app; one worker process per CPU the benchmark assigns (BENCH_CPUS),
// the usual way to run Node/Bun on more than one core in production.
const cluster = require('node:cluster');
const fs = require('node:fs');

const workers = parseInt(process.env.BENCH_CPUS || '1', 10);

if (cluster.isPrimary && workers > 1) {
  for (let i = 0; i < workers; i++) cluster.fork();
  cluster.on('exit', (worker, code) => {
    console.error(`worker ${worker.process.pid} exited with ${code}`);
    process.exit(1);
  });
} else {
  startWorker();
}

function startWorker() {
  const express = require('express');
  const jwt = require('jsonwebtoken');
  const pg = require('pg');
  const { Pool } = pg;

  // post.id is a bigint; node-postgres returns those as strings unless told
  // otherwise with its documented type parser hook. The ids fit a double.
  pg.types.setTypeParser(pg.types.builtins.INT8, (v) => parseInt(v, 10));

  const pool = new Pool({
    user: process.env.DATABASE_USER || 'postgres',
    host: process.env.DATABASE_HOST || 'db',
    database: process.env.DATABASE_NAME || 'postgres',
    password: process.env.DATABASE_PASSWORD || 'postgres',
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    max: Math.max(1, Math.floor(20 / workers)),
  });
  const migration = fs.readFileSync(`${__dirname}/migration.sql`).toString();

  const app = express();
  app.set('etag', false);
  app.set('x-powered-by', false);
  app.use(express.json());

  const intParam = (value, fallback) => {
    const n = parseInt(value, 10);
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  };

  app.get('/health', async (req, res) => {
    try {
      await pool.query(migration);
      res.send('ok');
    } catch (err) {
      res.status(503).send(`not ready: ${err.message}`);
    }
  });

  app.get('/no_db_endpoint/', (req, res) => {
    res.json({ message: 'No db endpoint' });
  });

  app.get('/notes/', async (req, res) => {
    try {
      const result = await pool.query({
        name: 'list-notes',
        text: 'SELECT id, title, content FROM note ORDER BY id LIMIT $1 OFFSET $2',
        values: [intParam(req.query.limit, 20), intParam(req.query.offset, 0)],
      });
      res.json(result.rows);
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  app.get('/notes/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(404).send('not found');
    try {
      const result = await pool.query({
        name: 'get-note',
        text: 'SELECT id, title, content FROM note WHERE id = $1',
        values: [id],
      });
      if (result.rows.length === 0) return res.status(404).send('not found');
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  app.post('/notes/', async (req, res) => {
    try {
      const { title, content } = req.body;
      const result = await pool.query({
        name: 'create-note',
        text: 'INSERT INTO note (title, content) VALUES ($1, $2) RETURNING id, title, content',
        values: [title, content],
      });
      res.status(201).json(result.rows[0]);
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  // ---- app_mix: a logged-in user's feed, posts and new posts. The tables and
  // data come from the benchmark's own init script (app_user, post). The login
  // check is a route middleware with jsonwebtoken (HS256, signature and exp on
  // every request); only these three routes use it.
  const jwtSecret = process.env.JWT_SECRET || '';
  const requireUser = (req, res, next) => {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'missing bearer token' });
    let claims;
    try {
      claims = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch (err) {
      return res.status(401).json({ error: 'invalid token' });
    }
    const userId = Number(claims.sub);
    if (typeof claims.exp !== 'number' || !Number.isInteger(userId)) {
      return res.status(401).json({ error: 'invalid token' });
    }
    req.userId = userId;
    next();
  };

  const chars = (s) => [...s].length;
  const validPost = (body) =>
    body !== null &&
    typeof body === 'object' &&
    typeof body.title === 'string' &&
    typeof body.body === 'string' &&
    chars(body.title) >= 1 &&
    chars(body.title) <= 200 &&
    chars(body.body) >= 1 &&
    chars(body.body) <= 5000;

  app.get('/feed/', requireUser, async (req, res) => {
    let limit = 20;
    if (req.query.limit !== undefined) {
      limit = /^\d+$/.test(req.query.limit) ? parseInt(req.query.limit, 10) : 0;
      if (limit < 1 || limit > 50) return res.status(400).json({ error: 'limit must be an integer from 1 to 50' });
    }
    try {
      const users = await pool.query({
        name: 'app-user',
        text: 'SELECT id, name, bio FROM app_user WHERE id = $1',
        values: [req.userId],
      });
      if (users.rows.length === 0) return res.status(404).json({ error: 'user not found' });
      const posts = await pool.query({
        name: 'app-feed',
        text: 'SELECT id, title, body, created_at FROM post WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
        values: [req.userId, limit],
      });
      res.json({ user: users.rows[0], posts: posts.rows, count: posts.rows.length });
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  app.get('/posts/:id', requireUser, async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'not found' });
    try {
      const result = await pool.query({
        name: 'app-post',
        text: 'SELECT id, user_id, title, body, created_at FROM post WHERE id = $1',
        values: [req.params.id],
      });
      if (result.rows.length === 0) return res.status(404).json({ error: 'not found' });
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  app.post('/posts/', requireUser, async (req, res) => {
    if (!validPost(req.body)) {
      return res.status(400).json({ error: 'title (1-200 characters) and body (1-5000) are required' });
    }
    try {
      const result = await pool.query({
        name: 'app-create-post',
        text: 'INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) RETURNING id, user_id, title, body, created_at',
        values: [req.userId, req.body.title, req.body.body],
      });
      res.status(201).json(result.rows[0]);
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  app.listen(8000, '0.0.0.0', () => console.log(`worker ${process.pid} listening on 8000`));
}
