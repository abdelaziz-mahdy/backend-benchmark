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

  app.onError((err, c) => c.text(err.message, 500));

  Bun.serve({ port: 8000, hostname: '0.0.0.0', reusePort: true, development: false, fetch: app.fetch });
  console.log(`worker ${process.pid} listening on 8000`);
}
