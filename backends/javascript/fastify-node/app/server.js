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

  app.listen({ port: 8000, host: '0.0.0.0' }).then(
    () => console.log(`worker ${process.pid} listening on 8000`),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
