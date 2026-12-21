# MiniAnnapolis (MA) — Specification

> A living, gamified cartoon city where every building is part of Anna's life, and every resident is a mini Anna.
> Status: v0.1 (2026-12-21). This document is the source of truth; update it when decisions change.

---

## 1. Vision

MiniAnnapolis has two jobs:

1. **Run my life.** Planning, scheduling, tracking, and consistency, with less friction than separate apps.
2. **Grow my dream life.** Daily manifestation practice drawing on Neville Goddard, Joe Dispenza, Reality Transurfing (Vadim Zeland) and Joseph Murphy.

The connecting idea is that **the city grows as I grow.** Practice and progress unlock districts, decorations and outfits, so the city is visible evidence of the life being built.

### Design principles
- **Alive at a glance.** You can read the state of my life from the city itself without opening anything.
- **Low friction.** Every daily action takes one tap or one sentence of voice.
- **Score actions, not outcomes.** Reward what I control (did the practice, did the week's actions). Never punish outcomes. This also keeps "importance" low, per Transurfing.
- **Identity first.** Mini Annas show that in some reality I already am the news anchor, the chef, the athlete, the scientist.
- **Sync, don't replace.** Calendars, email, Garmin, Goodreads and Obsidian stay where they are, and MA brings them together.

---

## 2. Platforms & architecture

| Surface | What it is | Contents |
|---|---|---|
| **Desktop (Mac)** | Full city, wrapped as a native Mac app (Tauri) | Everything |
| **Pocket MA (iPhone)** | PWA installed to the home screen, same codebase, phone layout | Calendar/day plan, messages, news, stories/audio, quick capture, bedtime audio |

```
apps/web      React + PixiJS city (desktop & phone layouts), PWA
apps/desktop  Tauri wrapper (Phase 0.5), local Obsidian vault access, macOS calendar access
apps/server   Node (Hono) API + SQLite + scheduled jobs (news at 05:55, syncs)
packages/shared  Shared types (buildings, tasks, events, notifications …)
```

- **Server** holds the data and runs the jobs (news generation, calendar/email/Garmin sync). It starts on localhost and later deploys to a small host (Fly.io/Railway) so the phone can reach it.
- **AI**: Claude API. The default model is Claude Opus 5.5. Bulk filtering (news triage, email sorting) can move to Claude Haiku 5.5 if cost matters, which is Anna's decision.
- **Voice**: speech-to-text for voice input; text-to-speech with a cloned "anchor Anna" voice (Anna's voice, transatlantic accent) for news, stories and affirmations.
- **Single user.** It should be easy to add multi-user later (every table has `user_id`), but that is not built now.

---

## 3. The City

### World
- A 2D, scrollable and zoomable top-down/¾-view town. Drag to pan, scroll or pinch to zoom.
- **Art direction**: original art inspired by early-2000s flash cartoons. Bold black outlines, flat saturated colours (pinks, mint, lilac, sky blue), glossy highlights, Y2K spy-gadget details. The art is original and does not reuse any show's characters or backgrounds.
- **Art production**: AI-generated from a **mini Anna character sheet** (front, side, back, expressions, outfits per building). Placeholder vector art is used until then.

### Alive at a glance
- Mini Annas walk the streets and work inside buildings. Their activity reflects real data (a mini Anna lifting at the Gym after a logged workout).
- The **sky follows the real time of day** (dawn, day, dusk, night with lit windows).
- **City weather reflects my state**: sunny when on track, clouds when overdue tasks pile up, rain on low-energy or low-mood days.
- Buildings glow or bounce when they need attention.
- Locked buildings show scaffolding and a "Coming soon" sign until built or unlocked.

### Notifications (in-world)
- **A plane trailing a banner** for headline items ("Sprint week 4 — 82%!").
- **A mini Anna walking up with a speech bubble** for building-specific nudges.
- **The news van** parks outside when the morning broadcast is ready.
- Real push notifications on the phone for time-critical items only.

---

## 4. Buildings

Phase numbers refer to §10.

### Productivity district
| Building | Purpose | Key features | Phase |
|---|---|---|---|
| **🕰️ Clock Tower** | Calendar and daily planning | Merged view of iCloud + personal Outlook + uni Outlook; **dedupe** (same title and time across calendars becomes one event); create events in MA that write to iCloud; time-blocking; daily plan ritual (§6) | 1 |
| **🕵️ HQ / Mission Control** | Today's dashboard | Today's missions (tasks), focus mode ("going undercover" timer), quick capture (text/voice) | 1 |
| **🏛️ Town Hall** | Goals and projects | Dream Life Profile, Discovery Quest, goal tree, 12-week sprints, weekly scorecard, Sunday review with mayor-Anna | 1 |
| **📺 News Studio** | Morning broadcast | §7 | 1 |
| **📮 Post Office** | Messages | Email triage across iCloud, personal Outlook and uni Outlook (summaries, "needs reply", drafts); "people I owe a reply" list for WhatsApp/Instagram with one-tap deep links | 2 |
| **🍳 Restaurant** | Meal planning | Vegetarian, high-protein, high-fibre, quick recipes; weekly batch plan (lunch prep ×4, dinner prep ×4, optional 3rd prep set); freezer inventory and "cook extra to freeze" prompts; recipe ratings and feedback that tune future suggestions; macros per portion; "ate meal prep #n" one-tap log | 2 |
| **🛒 Market** | Shopping | Shopping list generated from the meal plan minus the pantry ("what I already have"); grouped by aisle; 1–2 shops/week | 2 |
| **🏋️ Gym** | Training | Garmin sync (workouts, sleep, HRV, steps); exercise log; **stale progressive-overload alerts** (exercises not progressed in N sessions); consistency streaks. Program generation is later | 2 |
| **📚 Library** | Media and learning | Books, papers, films, shows, podcasts, YouTube; Goodreads shelves and reviews via RSS (read-only); Obsidian to-read list; paper suggestions (arXiv / Semantic Scholar / bioRxiv) with "add to Obsidian" (writes a markdown note); media suggestions | 3 |
| **🏦 Bank** | Money | Budget and spending, savings goals, dream-purchase funds, **nquant revenue tracking** | 3 |
| **🌱 Garden** | Habits | Each habit is a plant that grows with streaks and wilts gently when neglected | 3 |
| **🎓 University / Lab** | Learning and research | Courses, research projects, comp-neuro/AI reading queue (links to Library) | 4 |
| **💆 Spa** | Wellness | Sleep, mood, energy, cycle, water, supplements | 4 |
| **🏠 Apartment** | Home admin | Chores, cleaning rota, bills, appointments | 4 |
| **✈️ Airport** | Travel | Trips, bucket list, travel fund; planes double as notification carriers | 4 |

### Manifestation district
| Building | Based on | Key features | Phase |
|---|---|---|---|
| **🛏️ Bedroom** | Neville (SATS, revision), Murphy | Bedtime routine: quick day review, **revision** of one moment, then looping affirmations/"scene that implies the wish fulfilled" audio in anchor-Anna's voice; sleep timer | 1 |
| **🎬 Dream Cinema** | Neville, Dispenza | Speak a dream-life scene and get a polished narrated story (later illustrated) to replay | 4 |
| **🧘 Temple** | Dispenza | Guided meditations and breathwork; "old self vs new self" journaling | 4 |
| **🔭 Observatory (Variant Space)** | Transurfing | Slides (mental images); importance meter; pendulum tracker (what's draining me); outer-intention notes | 4 |
| **🪞 Hall of Mirrors** | Murphy, Neville | Affirmations, I AM statements, future-self letters, "already happened" journal entries | 4 |
| **🖼️ Gallery** | — | Vision board | 4 |
| **🗄️ Archive** | — | Evidence log: synchronicities, wins, manifestations that came true | 4 |
| **⛲ Wishing Well** | — | Daily gratitude (1–3 lines) | 4 |

**Paper journaling**: Anna journals on paper. MA offers "snap a page": photo, then transcription, then searchable with themes. Ticking "journaled ✓" without uploading is also supported.

---

## 5. Goal system

```
DREAM LIFE PROFILE   (the end state, by life area; written as present-tense identity)
 └─ 5-year chapters   (one sentence per area)
     └─ 1-year goals   (3–5 total; tagged necessary / want / nice-to-have)
         └─ 12-week sprint  (1–3 goals)
             └─ weekly actions + habits  (controllable "lead" measures)
                 └─ daily missions (HQ)
```

- Each goal requires a **why** (the felt reason) and a **scene** (a short moment implying it's done, which feeds the Bedroom audio).
- **Habits come from identity**: "What does the version of me who already has this do daily?" The answer becomes a Garden plant.
- **Weekly scorecard** = % of planned weekly actions done. 85% or more counts as a winning week. Outcomes are tracked but not scored.
- **Sunday review** (Town Hall): score the week, plan next week, put commitments into the calendar.

### Discovery Quest (building the Dream Life Profile)
Guided voice conversations with a mini Anna, one per session:
1. Perfect ordinary Tuesday, 5 years from now
2. Three alternative lives (current path / that path vanished / money and judgement irrelevant)
3. Envy and energy audit
4. 80th birthday speeches
5. Wheel of Life satisfaction scores

Claude extracts recurring themes and drafts the profile. Anna edits it. Goals are derived from the profile.

---

## 6. Daily & weekly loops

### Wake goal: 06:00
- Wake-up tracked via Garmin sleep data, or an "I'm up" tap. Streak in the Garden.
- The Bedroom suggests a bedtime target from the 06:00 goal and Garmin sleep needs.

### Morning (06:00 →)
1. *(Optional)* visualise / meditate (Temple or Bedroom audio).
2. **News episode** ready by 05:55 and played on the phone while getting ready (§7).
3. **Morning plan** (experiment arm A): 3-minute plan of today's top 3 missions and time blocks.

### Evening
1. **Evening plan** (experiment arm B): plan tomorrow during wind-down.
2. Bedroom routine: day review, revision, affirmations and visualisation audio, sleep.

### Planning-time experiment
Anna doesn't yet have a planning habit, and planning late in the workday is useless. **Two-week A/B test**: alternate morning-plan and evening-plan weeks, then compare completion rate and how the days felt, and adopt the winner. A "replan" button handles derailed days.

### Weekly
- Sunday review at Town Hall (§5), shopping list and meal-prep plan (Restaurant), Garden check.

---

## 7. MiniAnnapolis News

- **Format**: audio first (phone, background playback). Later, video with an animated anchor-Anna in the News Studio.
- **Length**: ~5 minutes (configurable).
- **Voice**: Anna's cloned voice with a transatlantic anchor accent.
- **Generated** daily at 05:30 by the server; ready by 05:55.
- **Segments**:
  1. Good morning, date, weather
  2. Today's calendar and missions
  3. Projects: sprint progress, milestones, achievements unlocked
  4. UK and world headlines (BBC, Guardian, Reuters)
  5. AI and comp-neuro roundup (Hugging Face Daily Papers, major lab blogs, Import AI, bioRxiv neuroscience, arXiv q-bio.NC, The Transmitter, Neuron, PLOS Comp Bio, eLife)
  6. **Dispatch from the Future**: a short report on Anna's dream life as if already real (from the Dream Life Profile)
  7. Affirmation of the day, then sign-off
- Thumbs up/down per story tunes the sources over time.

---

## 8. Gamification

- **XP and levels** overall and per skill (Planner, Athlete, Chef, Scholar, Creator, Mystic…).
- **Currency** ("sparkles") buys outfits, decorations and new buildings.
- **City growth**: districts unlock with level.
- **Boss battles**: big projects have HP that drops with milestones.
- **Achievements/badges** for streaks and firsts.
- **Manifestation**: XP for *practice* only, never for results.
- **Weather and mood** reflect state (see §3).

---

## 9. Integrations

| Integration | Approach | Notes |
|---|---|---|
| iCloud Calendar | CalDAV (app-specific password), server side | Read and write |
| Personal Outlook calendar + mail | Microsoft Graph (personal account) | Read; mail triage |
| Uni Outlook calendar + mail | Microsoft Graph (work/school) **or** ICS link fallback | Uni may block third-party consent, so test early |
| iCloud Mail | IMAP (app-specific password) | Read |
| WhatsApp / Instagram | **No automated reading** (no personal API; unofficial tools risk bans) | Manual "owe a reply" list + deep links |
| Garmin | Unofficial `garminconnect` (Python) | Approved by Anna; may break occasionally |
| MyFitnessPal | Not integrated (API closed) | The Restaurant's meal log covers most of it; Apple Health later if needed |
| Goodreads | Shelf/review RSS feeds | Read-only |
| Obsidian | Direct vault file access (desktop app) | Read the to-read list, write paper notes |
| Papers | arXiv, Semantic Scholar, bioRxiv APIs | Free |
| News | RSS + Guardian Open Platform | Free |
| Claude API | Anthropic SDK | Scripts, chats, recipes, triage, stories |
| TTS / voice clone | ElevenLabs-class provider | Choose during Phase 1 |

---

## 10. Roadmap

### Phase 0 — Foundations ← *current*
- [x] Spec
- [ ] Monorepo (web, server, shared)
- [ ] City prototype: pan/zoom, placeholder buildings, clickable building panels, walking mini Annas, day/night sky, plane-banner notifications, scaffolding on locked buildings
- [ ] Phone layout (Pocket MA) and PWA manifest
- [ ] Server: API, SQLite, notifications endpoint
- [ ] Tauri desktop wrapper
- [ ] Mini Anna character sheet and art-style exploration

### Phase 1 — Daily loop
Clock Tower (merged/deduped calendar, create events), HQ (missions, quick capture), Town Hall (Discovery Quest, goals, sprints, Sunday review), News (audio, 05:55), Bedroom (bedtime audio, revision), planning A/B experiment, deploy server for the phone.

### Phase 2
Post Office, Restaurant + Market, Gym.

### Phase 3
Library, Bank, Garden, gamification v1 (XP, sparkles, unlocks).

### Phase 4
Manifestation district, animated anchor video, remaining buildings, deeper gamification.

---

## 11. Core data model (initial)

`user` · `building` (id, unlocked, level) · `task` (title, due, mission_date, goal_id, status) · `calendar_event` (source, external_id, start, end, title, dedupe_key, canonical_id) · `goal` (title, tier: necessary|want|nice, horizon, why, scene, parent_id) · `sprint` (start, end, goal_ids) · `weekly_action` (sprint_id, week, title, done) · `habit` (title, identity_statement, schedule) · `habit_log` · `notification` (kind: plane|bubble|push, building_id, text, created_at, seen) · `xp_event` · `journal_entry` (kind, text, image_ref) · `news_episode` (date, script, audio_ref) · `recipe` / `meal_plan` / `pantry_item` · `workout` / `exercise_set` · `media_item` · `transaction`.

---

## 12. Estimated running costs (monthly)

| Item | Estimate |
|---|---|
| Claude API | ~£10–30 (less if bulk work moves to Haiku) |
| TTS / voice clone | ~£5–25 |
| Hosting + DB | £0–10 |
| News / research APIs | £0 |
| **Total** | **~£15–20 lean · £40–60 full** |

One-off: art generation ~£0–30. Optional Apple Developer account £79/yr (native iPhone app only).

---

## 13. Open questions
- Exact TTS provider and accent test (Phase 1).
- Whether the uni Outlook allows Graph consent (test at the start of Phase 1).
- Mini Anna look: hair, style, signature outfit (needed for the character sheet).
- Bank data source (manual entry, CSV import, or Open Banking aggregator).
