// The test fixtures (site/test/fixtures/data, made by make_fixtures.py).
import { join } from 'node:path';
import { fsSource } from '../src/lib/data-fs';

export const FIXTURES = join(process.cwd(), 'test', 'fixtures', 'data');
export const fixtures = () => fsSource(FIXTURES);

export const V5 = '2026-12-12_m2pro-10c-32g_01b54459_5f70';
export const V5_SMOKE = '2026-12-12_m2pro-10c-32g_v5smoke_0001';
export const V4 = '2026-12-11_m2pro-10c-32g_66386c96_65a9';
export const DEEP = '2026-11-30_m2pro-10c-32g_7e328bcb_cfda';
export const LEGACY = 'legacy-v1';
