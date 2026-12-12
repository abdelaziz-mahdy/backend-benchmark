import type { DataSourceOptions } from 'typeorm';
import { Note } from './notes/note.entity.js';
import { AppUser, Post } from './app-mix/entities.js';
import { CreateNote1700000000000 } from './migrations/1700000000000-CreateNote.js';

export const workers = parseInt(process.env.BENCH_CPUS || '1', 10);

// Shared by the app (TypeOrmModule) and the one-off migration run in main.ts.
export const dbOptions = {
  type: 'postgres' as const,
  host: process.env.DATABASE_HOST || 'db',
  port: parseInt(process.env.DATABASE_PORT || '5432', 10),
  database: process.env.DATABASE_NAME || 'postgres',
  username: process.env.DATABASE_USER || 'postgres',
  password: process.env.DATABASE_PASSWORD || 'postgres',
  entities: [Note, AppUser, Post],
  migrations: [CreateNote1700000000000],
  synchronize: false,
  logging: false,
  // post.id is a bigint; TypeORM returns those as strings unless asked to
  // parse them. The ids fit a double.
  parseInt8: true,
  // About 20 connections in total, split across the worker processes.
  poolSize: Math.max(1, Math.floor(20 / workers)),
} satisfies DataSourceOptions;
