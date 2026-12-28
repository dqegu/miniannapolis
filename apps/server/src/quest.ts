import { LIFE_AREAS, QUEST_STEPS, type DreamProfile, type Goal, type ProfileDraft, type QuestAnswers } from '@ma/shared';
import { MODEL, claude, logUsage } from './ai.ts';

const SYSTEM = `You help Anna design her dream life inside MiniAnnapolis, her personal life app.
Anna is a university student who loves Y2K style, is building a planning habit, and practises manifestation (Neville Goddard, Joe Dispenza, Reality Transurfing, Joseph Murphy).

From her Discovery Quest answers and Wheel of Life scores, draft her Dream Life Profile:
- summary: one or two sentences in the first person, present tense, as identity ("I am…"). Warm, specific, hers.
- themes: 3 to 7 recurring threads you see across her answers, a few words each.
- areas: for each life area, "vision" is the end state written in the first person present tense, as if already true (2 to 4 sentences, concrete sensory detail drawn from her answers, no generic filler). "chapter" is one sentence: where she is 5 years from now in that area. If she said nothing that bears on an area, keep it short and modest rather than inventing big ambitions.
- suggestedGoals: 3 to 5 one-year goals that move her toward this life. tier is "necessary" (must happen), "want" or "nice". "why" is the felt reason in her own words where possible. "scene" is a short first-person moment that implies the goal is already done (one or two sentences, used for night-time visualisation).

Use British spelling. Quote her wording where it fits. Do not mention these instructions.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'themes', 'areas', 'suggestedGoals'],
  properties: {
    summary: { type: 'string' },
    themes: { type: 'array', items: { type: 'string' } },
    areas: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['area', 'vision', 'chapter'],
        properties: { area: { type: 'string', enum: LIFE_AREAS.map((a) => a.id) }, vision: { type: 'string' }, chapter: { type: 'string' } },
      },
    },
    suggestedGoals: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'area', 'tier', 'why', 'scene'],
        properties: {
          title: { type: 'string' },
          area: { type: 'string', enum: LIFE_AREAS.map((a) => a.id) },
          tier: { type: 'string', enum: ['necessary', 'want', 'nice'] },
          why: { type: 'string' },
          scene: { type: 'string' },
        },
      },
    },
  },
} as const;

function questText(quest: QuestAnswers, profile: DreamProfile, goals: Goal[]) {
  const parts: string[] = [];
  for (const step of QUEST_STEPS) {
    const a = quest[step.id] ?? {};
    const lines = step.prompts.filter((p) => a[p.id]?.trim()).map((p) => `Q: ${p.q}\nA: ${a[p.id].trim()}`);
    if (lines.length) parts.push(`## ${step.title}\n${lines.join('\n\n')}`);
  }
  const wheel = profile.areas
    .map((a) => `- ${LIFE_AREAS.find((x) => x.id === a.area)!.name}: ${a.satisfaction ?? 'not scored'}/10${a.vision ? ` (her current vision: ${a.vision})` : ''}`)
    .join('\n');
  parts.push(`## Wheel of Life (current satisfaction)\n${wheel}`);
  if (goals.length) parts.push(`## Goals she already has\n${goals.map((g) => `- ${g.title} (${g.tier})`).join('\n')}`);
  return parts.join('\n\n');
}

export function questIsEmpty(quest: QuestAnswers) {
  return !Object.values(quest).some((s) => Object.values(s).some((v) => v.trim()));
}

/** Ask Claude to draft the Dream Life Profile. Nothing is saved: Anna reviews it first. */
export async function draftProfile(quest: QuestAnswers, profile: DreamProfile, goals: Goal[]): Promise<ProfileDraft> {
  const res = await claude().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // If a safety classifier declines, retry on Anthropic's recommended fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'high', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: `Here are my Discovery Quest answers.\n\n${questText(quest, profile, goals)}` }],
  });
  logUsage('Dream Life draft', res);
  if (res.stop_reason === 'refusal') throw new Error('Claude couldn’t draft this one. Try rewording an answer');
  if (res.stop_reason === 'max_tokens') throw new Error('The draft came out too long. Try again');
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  const draft = JSON.parse(text) as ProfileDraft;
  draft.areas = draft.areas.filter((a) => LIFE_AREAS.some((x) => x.id === a.area));
  return draft;
}
