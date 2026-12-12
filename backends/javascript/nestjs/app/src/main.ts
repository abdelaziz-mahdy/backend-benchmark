// NestJS app; one worker process per CPU the benchmark assigns (BENCH_CPUS),
// the usual way to run Node on more than one core in production. The primary
// runs the TypeORM migrations once before forking, so workers never race on
// schema changes.
import 'reflect-metadata';
import cluster from 'node:cluster';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module.js';
import { dbOptions, workers } from './db.config.js';

async function migrate(): Promise<void> {
  for (;;) {
    const ds = new DataSource({ ...dbOptions, poolSize: 1 });
    try {
      await ds.initialize();
      await ds.runMigrations();
      await ds.destroy();
      return;
    } catch (err) {
      console.error(`migration failed, retrying: ${(err as Error).message}`);
      if (ds.isInitialized) await ds.destroy().catch(() => {});
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

async function startWorker(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn'],
  });
  app.set('etag', false);
  app.disable('x-powered-by');
  await app.listen(8000, '0.0.0.0');
  console.log(`worker ${process.pid} listening on 8000`);
}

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
