// /llms.txt for AI agents: plain text, built with the pages.
import type { APIRoute } from 'astro';
import { everyFramework, latestContext } from '../lib/build';
import { llmsText } from '../lib/llms';

export const GET: APIRoute = async ({ site }) => {
  const ctx = await latestContext();
  const text = llmsText({ ...ctx, frameworks: await everyFramework(), origin: (site?.origin ?? '').replace(/\/$/, '') });
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
