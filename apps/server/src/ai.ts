import Anthropic from '@anthropic-ai/sdk';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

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
