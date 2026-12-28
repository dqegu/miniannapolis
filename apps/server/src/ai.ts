import Anthropic from '@anthropic-ai/sdk';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { db } from './db.ts';

export const MODEL = 'claude-opus-5-5';

let client: Anthropic | null = null;

/** Is there a Claude credential? An API key in apps/server/.env, or an `ant auth login` profile. */
export function aiReady() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || existsSync(join(homedir(), '.config', 'anthropic')));
}

export function claude() {
  if (!aiReady()) throw new AiNotConnected();
  // Resolves ANTHROPIC_API_KEY (loaded from .env), or an `ant auth login` profile.
  client ??= new Anthropic();
  return client;
}

export class AiNotConnected extends Error {
  constructor() {
    super('Claude is not connected yet. Add ANTHROPIC_API_KEY to apps/server/.env');
  }
}

/** Turn SDK errors into short messages for the UI. */
export function aiErrorMessage(e: unknown) {
  if (e instanceof AiNotConnected) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return 'Claude rejected the API key. Check ANTHROPIC_API_KEY in apps/server/.env';
  if (e instanceof Anthropic.RateLimitError) return 'Claude is busy right now. Try again in a minute';
  if (e instanceof Anthropic.APIError) {
    const msg = (e.error as { error?: { message?: string } } | undefined)?.error?.message ?? '';
    if (/credit balance/i.test(msg))
      return 'Your Claude API account is out of credit. Add credit at platform.claude.com → Settings → Billing, then try again';
    return msg ? `Claude error (${e.status}): ${msg}` : `Claude error (${e.status ?? 'network'})`;
  }
  return e instanceof Error ? e.message : 'Something went wrong talking to Claude';
}

// ---------------------------------------------------------------- usage log: every Claude call, with its cost

db.exec(`CREATE TABLE IF NOT EXISTS claude_usage (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  feature TEXT NOT NULL,
  model TEXT NOT NULL,
  input INTEGER NOT NULL DEFAULT 0,
  output INTEGER NOT NULL DEFAULT 0,
  cache_read INTEGER NOT NULL DEFAULT 0,
  cache_write INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  auto INTEGER NOT NULL DEFAULT 0
)`);

/** $ per million tokens [input, output]. A fallback answer may come from another model. */
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20], 'claude-opus-5': [5, 25], 'claude-opus-4-8': [5, 25], 'claude-opus-4-7': [5, 25],
  'claude-sonnet-5-5': [2, 10], 'claude-sonnet-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5],
};

export type AiFeature = 'Morning broadcast' | 'Sleep visualisation' | 'Journal reflection' | 'Dream Life draft';

interface UsageLike { model?: string; usage?: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } }

/** Record one call. Output includes Claude's thinking, which is billed as output. */
export function logUsage(feature: AiFeature, res: UsageLike, auto = false) {
  const u = res.usage ?? {};
  const model = res.model ?? MODEL;
  const [pin, pout] = PRICES[Object.keys(PRICES).find((k) => model.startsWith(k)) ?? MODEL] ?? PRICES[MODEL];
  const input = u.input_tokens ?? 0, output = u.output_tokens ?? 0, read = u.cache_read_input_tokens ?? 0, write = u.cache_creation_input_tokens ?? 0;
  const cost = (input * pin + output * pout + read * pin * 0.1 + write * pin * 1.25) / 1e6;
  db.prepare('INSERT INTO claude_usage (feature, model, input, output, cache_read, cache_write, cost, auto) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(feature, model, input, output, read, write, cost, auto ? 1 : 0);
}

export function usageSummary() {
  const month = new Date().toISOString().slice(0, 7);
  const byFeature = db.prepare(
    `SELECT feature, COUNT(*) AS calls, SUM(cost) AS cost, SUM(auto) AS auto FROM claude_usage WHERE substr(at, 1, 7) = ? GROUP BY feature ORDER BY cost DESC`,
  ).all(month) as Array<{ feature: string; calls: number; cost: number; auto: number }>;
  const recent = db.prepare('SELECT at, feature, input, output, cost, auto FROM claude_usage ORDER BY id DESC LIMIT 15').all() as
    Array<{ at: string; feature: string; input: number; output: number; cost: number; auto: number }>;
  const total = byFeature.reduce((n, f) => n + f.cost, 0);
  return { month, total, byFeature, recent: recent.map((r) => ({ ...r, auto: !!r.auto })) };
}
