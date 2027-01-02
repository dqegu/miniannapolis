// Shared domain types and the building registry for MiniAnnapolis.

export type District = 'productivity' | 'manifestation';
export type Phase = 1 | 2 | 3 | 4;

export type BuildingId =
  | 'clock-tower'
  | 'hq'
  | 'town-hall'
  | 'news-studio'
  | 'radio'
  | 'bedroom'
  | 'post-office'
  | 'restaurant'
  | 'market'
  | 'gym'
  | 'library'
  | 'bank'
  | 'garden'
  | 'university'
  | 'spa'
  | 'apartment'
  | 'airport'
  | 'dream-cinema'
  | 'temple'
  | 'observatory'
  | 'mirrors'
  | 'gallery'
  | 'archive'
  | 'wishing-well';

export interface BuildingInfo {
  id: BuildingId;
  name: string;
  emoji: string;
  district: District;
  /** Roadmap phase in which the building becomes functional (see SPEC.md §10). */
  phase: Phase;
  tagline: string;
  /** Shown in Pocket MA (the phone layout). */
  onPhone: boolean;
}

export const BUILDINGS: Record<BuildingId, BuildingInfo> = {
  'clock-tower': { id: 'clock-tower', name: 'Clock Tower', emoji: '🕰️', district: 'productivity', phase: 1, tagline: 'Your merged calendar and daily plan', onPhone: true },
  hq: { id: 'hq', name: 'HQ', emoji: '🕵️', district: 'productivity', phase: 1, tagline: "Today's missions and focus mode", onPhone: true },
  'town-hall': { id: 'town-hall', name: 'Town Hall', emoji: '🏛️', district: 'productivity', phase: 1, tagline: 'Dream life, goals and 12-week sprints', onPhone: false },
  'news-studio': { id: 'news-studio', name: 'News Studio', emoji: '📺', district: 'productivity', phase: 1, tagline: 'MiniAnnapolis News, every morning at 05:55', onPhone: true },
  radio: { id: 'radio', name: 'Radio Station', emoji: '📻', district: 'productivity', phase: 1, tagline: 'MA FM: your Spotify playlist, or 90s and 2000s movie songs', onPhone: true },
  bedroom: { id: 'bedroom', name: 'Bedroom', emoji: '🛏️', district: 'manifestation', phase: 1, tagline: 'Day review, sleep visualisation and bedtime', onPhone: true },
  'post-office': { id: 'post-office', name: 'Post Office', emoji: '📮', district: 'productivity', phase: 2, tagline: 'Email triage and people to reply to', onPhone: true },
  restaurant: { id: 'restaurant', name: 'Restaurant', emoji: '🍳', district: 'productivity', phase: 2, tagline: 'Food diary, calorie and macro targets, meal plan, batch cooking and freezer', onPhone: true },
  market: { id: 'market', name: 'Market', emoji: '🛒', district: 'productivity', phase: 2, tagline: 'Shopping list from the meal plan, minus what you have', onPhone: true },
  gym: { id: 'gym', name: 'Gym', emoji: '🏋️', district: 'productivity', phase: 2, tagline: 'Workouts, progressive overload, streaks and Garmin', onPhone: true },
  library: { id: 'library', name: 'Library', emoji: '📚', district: 'productivity', phase: 3, tagline: 'Books, papers, films, Obsidian and Goodreads', onPhone: false },
  bank: { id: 'bank', name: 'Bank', emoji: '🏦', district: 'productivity', phase: 3, tagline: 'Budget, savings and nquant revenue', onPhone: false },
  garden: { id: 'garden', name: 'Garden', emoji: '🌱', district: 'productivity', phase: 3, tagline: 'Habits that grow', onPhone: true },
  university: { id: 'university', name: 'University', emoji: '🎓', district: 'productivity', phase: 4, tagline: 'Courses and research', onPhone: false },
  spa: { id: 'spa', name: 'Spa', emoji: '💆', district: 'productivity', phase: 4, tagline: 'Sleep, mood, energy, cycle', onPhone: false },
  apartment: { id: 'apartment', name: 'Apartment', emoji: '🏠', district: 'productivity', phase: 4, tagline: 'Chores and life admin', onPhone: false },
  airport: { id: 'airport', name: 'Airport', emoji: '✈️', district: 'productivity', phase: 4, tagline: 'Trips and bucket list', onPhone: false },
  'dream-cinema': { id: 'dream-cinema', name: 'Dream Cinema', emoji: '🎬', district: 'manifestation', phase: 4, tagline: 'Your dream life, narrated', onPhone: true },
  temple: { id: 'temple', name: 'Temple', emoji: '🧘', district: 'manifestation', phase: 4, tagline: 'Meditation and the new self', onPhone: false },
  observatory: { id: 'observatory', name: 'Observatory', emoji: '🔭', district: 'manifestation', phase: 4, tagline: 'Variant space: slides, importance, pendulums', onPhone: false },
  mirrors: { id: 'mirrors', name: 'Hall of Mirrors', emoji: '🪞', district: 'manifestation', phase: 4, tagline: 'Affirmations and future-self letters', onPhone: false },
  gallery: { id: 'gallery', name: 'Gallery', emoji: '🖼️', district: 'manifestation', phase: 4, tagline: 'Vision board', onPhone: false },
  archive: { id: 'archive', name: 'Archive', emoji: '🗄️', district: 'manifestation', phase: 4, tagline: 'Evidence of everything coming true', onPhone: false },
  'wishing-well': { id: 'wishing-well', name: 'Wishing Well', emoji: '⛲', district: 'manifestation', phase: 4, tagline: 'Daily gratitude', onPhone: false },
};

/** Phases that have been built so far. Buildings in later phases show scaffolding. */
export const CURRENT_PHASE: Phase | 0 = 0;

export type NotificationKind = 'plane' | 'bubble' | 'push';

export interface MANotification {
  id: number;
  kind: NotificationKind;
  buildingId: BuildingId | null;
  text: string;
  createdAt: string;
  seen: boolean;
}

// ---------------------------------------------------------------- Clock Tower: calendar

export type CalendarSourceId = 'icloud' | 'outlook-personal' | 'outlook-uni';

export interface CalendarSourceStatus {
  id: CalendarSourceId;
  name: string;
  ok: boolean;
  error: string | null;
  /** Can MA add and delete events here? (iCloud yes, published Outlook links are read-only.) */
  editable: boolean;
  events: number;
}

export interface CalendarEvent {
  /** Stable per occurrence: source uid + start. */
  id: string;
  title: string;
  /** ISO date-time for timed events; YYYY-MM-DD for all-day events. */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  /** Every calendar this event appears in (duplicates are merged). */
  sources: CalendarSourceId[];
  /** Which calendar inside the source, e.g. "Home" or "Work". */
  calendarName: string;
  recurring: boolean;
  /** Present when the event can be deleted from MA (personal iCloud "Home" calendar only). */
  href: string | null;
}

export interface CalendarResponse {
  events: CalendarEvent[];
  sources: CalendarSourceStatus[];
  syncedAt: string | null;
}

export interface NewCalendarEvent {
  title: string;
  start: string;
  end: string;
  allDay?: boolean;
}

// ---------------------------------------------------------------- Clock Tower: daily plans

export interface PlanPriority {
  text: string;
  done: boolean;
  /** Optional time block, HH:MM local. */
  start: string | null;
  minutes: number | null;
}

/** When the plan was made: the morning of the day, or the evening before. */
export type PlanMode = 'morning' | 'evening' | 'during';

export interface DayPlan {
  date: string; // YYYY-MM-DD
  priorities: PlanPriority[];
  wake: string; // HH:MM
  bed: string; // HH:MM, the night before this day
  note: string;
  plannedAt: string | null;
  mode: PlanMode | null;
}

export interface PlanStats {
  /** Consecutive days (ending today or tomorrow) with a plan. */
  streak: number;
  /** The morning-vs-evening planning experiment: how much of each plan got done. */
  experiment: Record<'morning' | 'evening', { days: number; completion: number | null }>;
}

// ---------------------------------------------------------------- Town Hall: dream life, goals, sprints

export const LIFE_AREAS = [
  { id: 'health', name: 'Health & body', emoji: '💪' },
  { id: 'mind', name: 'Mind & spirit', emoji: '🔮' },
  { id: 'career', name: 'Career & study', emoji: '🎓' },
  { id: 'money', name: 'Money', emoji: '💸' },
  { id: 'love', name: 'Love', emoji: '💖' },
  { id: 'people', name: 'Friends & family', emoji: '👯‍♀️' },
  { id: 'home', name: 'Home & style', emoji: '🏡' },
  { id: 'fun', name: 'Fun & adventure', emoji: '✈️' },
] as const;
export type LifeAreaId = (typeof LIFE_AREAS)[number]['id'];

export interface DreamArea {
  area: LifeAreaId;
  /** Wheel of Life score, 1–10. */
  satisfaction: number | null;
  /** The end state, present tense, as identity ("I am…", "I live…"). */
  vision: string;
  /** The 5-year chapter: one sentence. */
  chapter: string;
}

export interface DreamProfile {
  /** One or two "I am" sentences that sum up the dream life. */
  summary: string;
  themes: string[];
  areas: DreamArea[];
  updatedAt: string | null;
}

/** Discovery Quest answers: quest step id -> prompt id -> answer. */
export type QuestAnswers = Record<string, Record<string, string>>;

export type GoalTier = 'necessary' | 'want' | 'nice';
export type GoalStatus = 'active' | 'done' | 'parked';

export interface Milestone {
  id: string;
  text: string;
  done: boolean;
}

/** A 1-year goal. */
export interface Goal {
  id: number;
  title: string;
  area: LifeAreaId;
  tier: GoalTier;
  /** The felt reason. */
  why: string;
  /** A short moment implying it's already done (feeds the Bedroom). */
  scene: string;
  /** "What does the me who has this do daily?" (becomes a Garden habit later). */
  identity: string;
  milestones: Milestone[];
  status: GoalStatus;
  createdAt: string;
}

export type NewGoal = Pick<Goal, 'title' | 'area' | 'tier'> & Partial<Pick<Goal, 'why' | 'scene' | 'identity'>>;

/** A 12-week sprint. */
export interface Sprint {
  id: number;
  /** Monday the sprint starts, YYYY-MM-DD. */
  start: string;
  /** Sunday the sprint ends (start + 83 days). */
  end: string;
  goalIds: number[];
}

/** A controllable weekly action (a lead measure). */
export interface WeeklyAction {
  id: number;
  sprintId: number;
  /** Week of the sprint, 1–12. */
  week: number;
  goalId: number | null;
  title: string;
  done: boolean;
  /** Optional calendar slot, local "YYYY-MM-DDTHH:MM". */
  when: string | null;
}

export interface WeekReview {
  sprintId: number;
  week: number;
  wins: string;
  lessons: string;
  /** % of planned actions done when the review was saved. */
  score: number;
  reviewedAt: string;
}

export interface TownHallState {
  profile: DreamProfile;
  quest: QuestAnswers;
  goals: Goal[];
  /** The sprint running today (or the next one queued), else null. */
  sprint: Sprint | null;
  /** Week of `sprint` that contains today (1–12; 0 if it hasn't started). */
  week: number;
  actions: WeeklyAction[];
  reviews: WeekReview[];
  /** Is a Claude credential configured on the server? */
  aiReady: boolean;
}

/** What Claude drafts from the Discovery Quest. Anna edits before saving. */
export interface ProfileDraft {
  summary: string;
  themes: string[];
  areas: Array<{ area: LifeAreaId; vision: string; chapter: string }>;
  suggestedGoals: Array<{ title: string; area: LifeAreaId; tier: GoalTier; why: string; scene: string }>;
}

/** The Discovery Quest: five sessions that build the Dream Life Profile. (Wheel of Life scores live on the profile.) */
export const QUEST_STEPS = [
  {
    id: 'tuesday',
    title: 'A perfect ordinary Tuesday',
    emoji: '☀️',
    intro: 'Five years from now. Not a holiday: an ordinary Tuesday in the life you actually want.',
    prompts: [
      { id: 'morning', q: 'You wake up. Where are you, who is there, what do you see? What do you do first?' },
      { id: 'day', q: 'What does the middle of the day look like? What work are you doing, with whom, and how does it feel?' },
      { id: 'evening', q: 'The evening: where, who with, what you eat, what you do before bed.' },
      { id: 'feeling', q: 'Going to sleep that night, what do you feel? What makes it a good day?' },
    ],
  },
  {
    id: 'lives',
    title: 'Three alternative lives',
    emoji: '🔀',
    intro: 'Sketch three different 5-year lives. Don’t judge them; just describe them.',
    prompts: [
      { id: 'current', q: 'Life 1: your current path keeps going. Where does it lead?' },
      { id: 'vanished', q: 'Life 2: that path disappears overnight. What do you do instead?' },
      { id: 'free', q: 'Life 3: money and other people’s opinions don’t matter at all. What do you do?' },
      { id: 'pull', q: 'Which parts of these lives pull at you most, and why?' },
    ],
  },
  {
    id: 'envy',
    title: 'Envy & energy audit',
    emoji: '⚡',
    intro: 'Envy is a compass. Energy is data.',
    prompts: [
      { id: 'envy', q: 'Who do you envy (people you know, creators, anyone)? What exactly about their life?' },
      { id: 'energy', q: 'What gives you energy? When do you lose track of time?' },
      { id: 'drain', q: 'What drains you, even if you’re good at it?' },
    ],
  },
  {
    id: 'birthday',
    title: 'Your 80th birthday',
    emoji: '🎂',
    intro: 'Your 80th birthday party. Three people stand up to speak about you.',
    prompts: [
      { id: 'family', q: 'Someone from your family. What do you want them to say?' },
      { id: 'friend', q: 'A close friend. What do you want them to say?' },
      { id: 'work', q: 'Someone from your work or field. What do you want them to say?' },
    ],
  },
] as const;

/**
 * The 12 weeks of a sprint as [first day, last day] (YYYY-MM-DD).
 * Weeks run Monday to Sunday so reviews always fall on a Sunday. If the sprint
 * starts mid-week, week 1 runs from the start day to the Sunday after next
 * (e.g. Fri 1 Jan → Sun 10 Jan), then normal weeks follow.
 */
export function sprintWeeks(start: string): Array<[string, string]> {
  const at = (date: string, n: number) => {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const dow = new Date(`${start}T12:00:00`).getDay(); // 0 = Sunday
  let firstEnd = at(start, (7 - dow) % 7); // first Sunday on or after start
  if (dow !== 1) firstEnd = at(firstEnd, 7); // a mid-week start absorbs the stub into week 1
  const weeks: Array<[string, string]> = [[start, firstEnd]];
  for (let w = 1; w < 12; w++) weeks.push([at(firstEnd, 7 * (w - 1) + 1), at(firstEnd, 7 * w)]);
  return weeks;
}

/** Which week of the sprint `date` falls in: 1–12, or 0 before it starts. */
export function sprintWeekOf(start: string, date: string): number {
  if (date < start) return 0;
  const i = sprintWeeks(start).findIndex(([, to]) => date <= to);
  return i < 0 ? 12 : i + 1;
}

// ---------------------------------------------------------------- Radio Station

export interface RadioTrack {
  /** Spotify track id. */
  id: string;
  title: string;
  artist: string;
  film: string;
  year: number;
}

/** Chick Flick FM: plays when no Spotify playlist is chosen. Every id checked against Spotify. */
export const CHICK_FLICK_FM: RadioTrack[] = [
  { id: '4Ohb7BXQ0Zp3EBSpHzMRJH', title: 'Perfect Day', artist: 'Hoku', film: 'Legally Blonde', year: 2001 },
  { id: '5p9XWUdvbUzmPCukOmwoU3', title: 'Suddenly I See', artist: 'KT Tunstall', film: 'The Devil Wears Prada', year: 2006 },
  { id: '7J1S5n6Kn4wZEu6xrBT0gk', title: 'What Dreams Are Made Of', artist: 'Hilary Duff', film: 'The Lizzie McGuire Movie', year: 2003 },
  { id: '754kgU5rWscRTfvlsuEwFp', title: 'Kiss Me', artist: 'Sixpence None the Richer', film: "She's All That", year: 1999 },
  { id: '1UIcXPLmKyPeCDapvMP2hG', title: 'Supergirl!', artist: 'Krystal', film: 'The Princess Diaries', year: 2001 },
  { id: '4z4PB23xYTg1oANmyZovsw', title: "Why Can't I?", artist: 'Liz Phair', film: '13 Going on 30', year: 2004 },
  { id: '0jmHObvVIbWJse3OoE4Jmz', title: 'Kids in America', artist: 'The Muffs', film: 'Clueless', year: 1995 },
  { id: '69Zl2MdeQE8twZdiMXJXxZ', title: 'Ultimate', artist: 'Lindsay Lohan', film: 'Freaky Friday', year: 2003 },
  { id: '3YtS8wYzkeN386Sn3k2TXJ', title: 'Rip Her to Shreds', artist: 'Boomkat', film: 'Mean Girls', year: 2004 },
  { id: '4BTGKnL3SJLoYVyt1G4xKr', title: 'Watch Me Shine', artist: 'Joanna Pacitti', film: 'Legally Blonde', year: 2001 },
  { id: '3JSlThUtSZKbwhO9dURnxB', title: 'I Want You to Want Me', artist: 'Letters to Cleo', film: '10 Things I Hate About You', year: 1999 },
  { id: '17xAjxyUW68z2BJ5tOQBee', title: 'Breakaway', artist: 'Kelly Clarkson', film: 'The Princess Diaries 2', year: 2004 },
  { id: '7q3qX7Ees3FZtRFJXWgPZs', title: "It's Raining Men", artist: 'Geri Halliwell', film: "Bridget Jones's Diary", year: 2001 },
  { id: '4yjq6ABrdGjvvNpv4mlA36', title: 'Vogue', artist: 'Madonna', film: 'The Devil Wears Prada', year: 2006 },
  { id: '6yT86bU8625XcaQhuXYY38', title: 'Beautiful Soul', artist: 'Jesse McCartney', film: 'A Cinderella Story', year: 2004 },
  { id: '7GbqE3MlkKosIaCvf50JRK', title: 'Lady Marmalade', artist: "Christina Aguilera, Lil' Kim, Mýa & P!nk", film: 'Moulin Rouge!', year: 2001 },
  { id: '0Wm7HIduuSXrbsiFsGLzOh', title: 'Miracles Happen', artist: 'Myra', film: 'The Princess Diaries', year: 2001 },
  { id: '5b6v3PGTEXnOEh4hy9aPhS', title: 'Mickey', artist: 'Toni Basil', film: 'Bring It On', year: 2000 },
  { id: '3XpgLBx3TGuDIFV5gUaR0w', title: 'Only Hope', artist: 'Mandy Moore', film: 'A Walk to Remember', year: 2002 },
  { id: '4SVvJOgO3N8Sx0SyXomTDq', title: 'Love Is All Around', artist: 'Wet Wet Wet', film: 'Four Weddings and a Funeral', year: 1994 },
];

/** A Spotify playlist or album chosen for the radio. */
export interface RadioPlaylist {
  /** e.g. spotify:playlist:37i9dQZF1DXcBWIGoYBM5M */
  uri: string;
  name: string;
  url: string;
}

export interface RadioSettings {
  playlist: RadioPlaylist | null;
}

// ---------------------------------------------------------------- Friends and the city cast

export type HairStyle = 'long' | 'bob' | 'bun' | 'afro' | 'braids' | 'short';

/** How a little person in the city looks. */
export interface PersonLook {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  top: string;
  bottom: string;
  /** Flared trousers instead of a mini skirt. */
  flares: boolean;
  shoes: string;
  glasses: boolean;
}

/** What a character is animated doing. */
export type CastPose =
  | 'reading' | 'gardening' | 'dancing' | 'writing' | 'waving' | 'cooking'
  | 'exercising' | 'phone' | 'presenting' | 'wishing' | 'painting' | 'chatting';

export const CAST_POSES: Array<{ id: CastPose; label: string }> = [
  { id: 'waving', label: '👋 Waving hello' },
  { id: 'chatting', label: '💬 Chatting' },
  { id: 'reading', label: '📖 Reading' },
  { id: 'writing', label: '📝 Writing or studying' },
  { id: 'phone', label: '📱 On the phone' },
  { id: 'dancing', label: '💃 Dancing' },
  { id: 'exercising', label: '🏃‍♀️ Working out' },
  { id: 'cooking', label: '🍳 Cooking' },
  { id: 'gardening', label: '🌷 Gardening' },
  { id: 'painting', label: '🎨 Painting' },
  { id: 'presenting', label: '🎤 Presenting' },
  { id: 'wishing', label: '🪙 Making a wish' },
];

export interface Friend {
  id: string;
  name: string;
  look: PersonLook;
  /** Where in MiniAnnapolis they hang out. */
  place: BuildingId;
  pose: CastPose;
  /** What they do, in your words: "studying medicine", "my gym buddy". */
  doing: string;
  createdAt: string;
}

export type NewFriend = Omit<Friend, 'id' | 'createdAt'>;

export const SKIN_TONES = ['#f6d7c3', '#eac09f', '#d6a07a', '#b87a52', '#8a5636', '#6b3f26', '#4a2a19'];
export const HAIR_COLOURS = ['#120d0c', '#3b2417', '#6a4126', '#b5793f', '#e8c47a', '#c0392b', '#ff7eb6', '#9b5cff'];

// ---------------------------------------------------------------- HQ: missions, focus, quick capture

/** Focus timer lengths offered by default, in minutes. */
export const FOCUS_PRESETS = [25, 60, 90, 120] as const;

export interface Mission {
  id: number;
  date: string; // YYYY-MM-DD
  title: string;
  goalId: number | null;
  /** The Town Hall weekly action this came from, if any. */
  actionId: number | null;
  /** Index into that day's Clock Tower priorities, if it came from there. */
  planIndex: number | null;
  done: boolean;
  position: number;
  /** Minutes spent undercover on this mission. */
  focusMinutes: number;
  createdAt: string;
  doneAt: string | null;
}

export interface FocusSession {
  id: number;
  missionId: number | null;
  title: string;
  minutes: number;
  startedAt: string; // ISO
  endsAt: string; // ISO
  endedAt: string | null;
  completed: boolean;
}

export interface CaptureItem {
  id: number;
  text: string;
  /** URL of a recorded voice note, if any. */
  audio: string | null;
  createdAt: string;
}

export interface HQSettings {
  /** Run macOS Shortcuts to switch a Focus on and off with each mission. */
  macFocus: boolean;
  onShortcut: string;
  offShortcut: string;
}

export interface HQState {
  date: string;
  missions: Mission[];
  /** Unfinished missions from the last week, waiting to be rolled over or dropped. */
  leftover: Mission[];
  /** This week's unfinished sprint actions that aren't missions today. */
  sprintActions: WeeklyAction[];
  goals: Array<Pick<Goal, 'id' | 'title' | 'area'>>;
  session: FocusSession | null;
  /** The most recently finished session (for the "mission complete" moment). */
  lastSession: FocusSession | null;
  inbox: CaptureItem[];
  settings: HQSettings;
  /** Can the server run macOS Shortcuts (it's on a Mac)? */
  canRunShortcuts: boolean;
  todayFocusMinutes: number;
}

// ---------------------------------------------------------------- News Studio: MiniAnnapolis News

export type NewsSegmentId = 'morning' | 'day' | 'projects' | 'headlines' | 'science' | 'future' | 'affirmation';

export interface NewsStory {
  id: string;
  headline: string;
  source: string;
  url: string | null;
  /** What Anchor Anna says about it. */
  spoken: string;
  /** Anna's thumbs: 1 up, -1 down, 0 none. */
  vote: 1 | -1 | 0;
}

export interface NewsSegment {
  id: NewsSegmentId;
  title: string;
  /** Spoken before the stories (or the whole segment when it has none). */
  intro: string;
  stories: NewsStory[];
}

export type NewsStage = 'gathering' | 'writing' | 'recording' | 'mixing';

export interface NewsExtras {
  uk: NewsStory[];
  world: NewsStory[];
  science: NewsStory[];
}

/** Who reads the news: Anna's own cloned voice, or a built-in Mac voice. */
export type NewsEngine = 'anna' | 'mac';

export interface NewsEpisode {
  date: string; // YYYY-MM-DD
  status: 'generating' | 'ready' | 'failed';
  stage: NewsStage | null;
  /** While recording: chunks done of total. */
  progress: { done: number; of: number } | null;
  segments: NewsSegment[];
  /** Everything else from this morning's feeds, for reading. */
  extras: NewsExtras;
  /** /api-relative URL of the audio, when ready. */
  audio: string | null;
  durationSec: number | null;
  voice: string | null;
  createdAt: string;
  error: string | null;
}

export interface NewsSettings {
  /** Make the broadcast automatically each morning. */
  auto: boolean;
  /** When to start making it, HH:MM (ready about 25 minutes later). */
  time: string;
  /** Target length in minutes. */
  minutes: number;
  engine: NewsEngine;
  /** macOS voice name (when engine is 'mac'). */
  voice: string;
  /** Quiet background music under the broadcast. */
  music: boolean;
  /** Words per minute. */
  rate: number;
  /** Where the weather is for. */
  place: { name: string; lat: number; lon: number };
}

export interface NewsState {
  today: NewsEpisode | null;
  recent: Array<Pick<NewsEpisode, 'date' | 'durationSec' | 'status'>>;
  settings: NewsSettings;
  /** English voices installed on the Mac. */
  voices: string[];
  aiReady: boolean;
  /** Can the server make audio (it's on a Mac)? */
  canSpeak: boolean;
  /** Anna's own voice: is the engine installed, and has she recorded a sample? */
  ownVoice: { installed: boolean; sample: { refText: string; recordedAt: string; durationSec: number } | null };
}

// ---------------------------------------------------------------- Bedroom: day review, sleep visualisation, bedtime

export interface ReviewAnswer {
  /** Which guided prompt this answers. */
  id: 'proud' | 'change' | 'tomorrow';
  text: string;
}

export interface DayReview {
  date: string; // the day being reviewed, YYYY-MM-DD
  /** 1–5, or null before she rates it. */
  rating: number | null;
  answers: ReviewAnswer[];
  /** Free journal, optional. */
  journal: string;
  /** Claude's short reflection on the journal, when she asks for one. */
  reflection: string | null;
  /** Set when she finishes the guided review. */
  doneAt: string | null;
}

export type SleepStage = 'writing' | 'recording' | 'mixing';

export interface SleepVisualisation {
  date: string; // the night it's for
  status: 'generating' | 'ready' | 'failed';
  stage: SleepStage | null;
  progress: { done: number; of: number } | null;
  /** What tonight's scene is about (a goal or a dream-life area). */
  theme: string;
  title: string;
  /** The script, paragraph by paragraph. */
  paragraphs: string[];
  audio: string | null;
  durationSec: number | null;
  voice: string | null;
  createdAt: string;
  error: string | null;
}

export interface BedroomSettings {
  /** Wake-up time, HH:MM. */
  wake: string;
  /** Hours of sleep to aim for; bedtime = wake − this. */
  sleepHours: number;
  /** Minutes before bedtime that wind-down starts. */
  windDownMinutes: number;
  /** Remind her when wind-down starts. */
  nudge: boolean;
  /** Turn on a Sleep Focus through Shortcuts at wind-down, off at wake. */
  sleepFocus: boolean;
  onShortcut: string;
  offShortcut: string;
  /** Make tonight's visualisation automatically at wind-down. */
  autoVisualise: boolean;
  /** Spoken length in minutes (the music carries on a little after). */
  minutes: number;
  engine: NewsEngine;
  music: boolean;
}

export interface BedroomState {
  /** Today's date, and the evening being reviewed. */
  date: string;
  review: DayReview;
  /** The day's missions, for the review. */
  missions: Mission[];
  focusMinutes: number;
  visualisation: SleepVisualisation | null;
  /** Earlier visualisations that are still on disk. */
  recent: Array<Pick<SleepVisualisation, 'date' | 'title' | 'durationSec'>>;
  /** Goals and dream-life areas she can pick tonight's scene from. */
  themes: string[];
  settings: BedroomSettings;
  /** Derived from settings, HH:MM. */
  bedtime: string;
  windDown: string;
  /** Is it wind-down time right now? */
  windingDown: boolean;
  /** When she said she went to bed tonight (ISO), if she has. */
  inBedAt: string | null;
  /** Nights in a row in bed by bedtime (15 min grace). */
  streak: number;
  /** The last 7 nights: in bed on time, late, or not logged. */
  week: Array<{ night: string; status: 'on-time' | 'late' | 'none' }>;
  aiReady: boolean;
  canSpeak: boolean;
  canRunShortcuts: boolean;
  ownVoice: { installed: boolean; ready: boolean };
}

// ---------------------------------------------------------------- Routines (🔔 panel)

export type RoutineId = 'morning' | 'winddown' | 'weekly';

/** Things MA can tick for you when you do them in the app. */
export type RoutineAuto = 'broadcast' | 'plan-today' | 'review' | 'journal' | 'plan-tomorrow' | 'visualisation' | 'in-bed' | 'week-review' | 'plan-week' | 'inbox-zero' | 'workout' | 'meal-plan';

export const ROUTINE_AUTO_LABELS: Record<RoutineAuto, string> = {
  broadcast: 'when you play the morning broadcast',
  'plan-today': 'when you plan today at the Clock Tower',
  review: 'when you finish the day review in the Bedroom',
  journal: 'when you write in the Bedroom journal',
  'plan-tomorrow': 'when you plan tomorrow at the Clock Tower',
  visualisation: 'when you play the sleep visualisation',
  'in-bed': "when you tap I'm in bed",
  'week-review': 'when you do the Sunday review in the Town Hall',
  'plan-week': "when next week's sprint actions are planned",
  'inbox-zero': 'when the HQ inbox is empty',
  workout: 'when a workout is logged at the Gym (or synced from Garmin)',
  'meal-plan': 'when 4+ meals are planned for the week at the Restaurant',
};

export interface RoutineItem {
  id: number;
  title: string;
  auto: RoutineAuto | null;
  done: boolean;
  /** Ticked automatically by MA, or by you. */
  doneBy: 'auto' | 'you' | null;
}

export interface Routine {
  id: RoutineId;
  title: string;
  emoji: string;
  /** The day (or Monday of the week) this checklist is for. */
  period: string;
  /** Is it this routine's time right now? */
  current: boolean;
  /** When it's on, in words ("from 21:15"). */
  when: string;
  items: RoutineItem[];
}

export interface NotificationsState {
  routines: Routine[];
  notifications: MANotification[];
  unseen: number;
}

// ---------------------------------------------------------------- Levels, skills, sparkles, badges

export type SkillId = 'planner' | 'focus' | 'dreamer' | 'scholar' | 'athlete' | 'chef' | 'gardener' | 'creator';

export const SKILLS: Record<SkillId, { name: string; emoji: string; from: string; live: boolean }> = {
  planner: { name: 'Planner', emoji: '🗓️', from: 'Missions, day plans, sprint actions, Sunday reviews, morning and weekly routines', live: true },
  focus: { name: 'Focus', emoji: '🕶️', from: 'Time undercover in HQ', live: true },
  dreamer: { name: 'Dreamer', emoji: '🌙', from: 'Day reviews, journalling, visualisations, bedtime, goals and your dream life', live: true },
  scholar: { name: 'Scholar', emoji: '📚', from: 'Listening to the news (and the Library and University, later)', live: true },
  athlete: { name: 'Athlete', emoji: '💪', from: 'Workouts, sets, PRs and step goals at the Gym', live: true },
  chef: { name: 'Chef', emoji: '🍳', from: 'Meal plans, batch cooking, recipes, ratings and your food diary at the Restaurant', live: true },
  gardener: { name: 'Gardener', emoji: '🌱', from: 'Habits kept at the Garden', live: true },
  creator: { name: 'Creator', emoji: '🎨', from: 'Projects and making things, later', live: false },
};

/** The level a building opens at (once it's built). */
export const UNLOCK_LEVEL: Record<BuildingId, number> = {
  'clock-tower': 1, hq: 1, 'town-hall': 1, 'news-studio': 1, radio: 1, bedroom: 1,
  'post-office': 3, gym: 3, restaurant: 4, market: 4,
  garden: 4, library: 6, bank: 7,
  'wishing-well': 8, mirrors: 9, university: 10, spa: 10, apartment: 11, gallery: 12, temple: 13,
  'dream-cinema': 14, airport: 15, archive: 16, observatory: 18,
};

export interface SkillLevel { id: SkillId; xp: number; level: number; into: number; need: number }

export interface Badge {
  id: string;
  name: string;
  emoji: string;
  how: string;
  earnedAt: string | null;
}

export interface XpEvent { at: string; skill: SkillId; xp: number; reason: string }

export interface Profile {
  xp: number;
  level: number;
  /** XP into this level, and needed for the next. */
  into: number;
  need: number;
  skills: SkillLevel[];
  sparkles: number;
  badges: Badge[];
  recent: XpEvent[];
  today: number;
}

/** Buildings whose insides have been built (the rest show scaffolding). */
export const BUILT: BuildingId[] = ['clock-tower', 'hq', 'town-hall', 'news-studio', 'radio', 'bedroom', 'gym', 'restaurant', 'market', 'garden'];

// ---------------------------------------------------------------- Gym

/** weight: kg × reps · reps: bodyweight reps · time: seconds held. */
export type ExerciseKind = 'weight' | 'reps' | 'time';

export interface Exercise {
  id: number;
  name: string;
  kind: ExerciseKind;
  /** How much to add when it's time to go up (kg, reps or seconds). */
  increment: number;
}

export interface SetEntry {
  id: number;
  reps: number | null;
  /** kg */
  weight: number | null;
  seconds: number | null;
  done: boolean;
}

export interface SetValues { reps: number | null; weight: number | null; seconds: number | null }

export interface OverloadHint {
  exerciseId: number;
  name: string;
  /** Sessions in a row without beating the best before them. */
  sinceProgress: number;
  stale: boolean;
  best: string;
  /** e.g. "Try 42.5 kg × 8" */
  suggestion: string;
  next: SetValues;
  lastDate: string;
}

export interface WorkoutExercise {
  exercise: Exercise;
  sets: SetEntry[];
  /** What you did last time. */
  last: { date: string; sets: SetValues[] } | null;
  hint: OverloadHint | null;
  pr: boolean;
}

export interface Workout {
  id: number;
  date: string;
  name: string;
  templateId: number | null;
  source: 'manual' | 'garmin';
  garminId: number | null;
  /** Garmin activity type, e.g. strength_training, running, walking. */
  type: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationS: number | null;
  distanceM: number | null;
  calories: number | null;
  avgHr: number | null;
  notes: string;
  exercises: WorkoutExercise[];
  /** Names of exercises with a new personal best in this workout. */
  prs: string[];
  setCount: number;
  volume: number;
}

export interface TemplateExercise { exerciseId: number; name: string; kind: ExerciseKind; sets: number; reps: number }
export interface WorkoutTemplate { id: number; name: string; exercises: TemplateExercise[] }

export interface GarminDay {
  date: string;
  steps: number | null;
  stepGoal: number | null;
  restingHr: number | null;
  activeKcal: number | null;
  bodyBattery: number | null;
  sleepS: number | null;
  sleepScore: number | null;
  hrv: number | null;
  hrvStatus: string | null;
  /** When Garmin says you woke up (main sleep), "HH:MM". */
  wakeAt?: string | null;
}

export interface GarminStatus {
  /** The Garmin helper is installed on this Mac. */
  installed: boolean;
  /** GARMIN_EMAIL and GARMIN_PASSWORD are in .env. */
  hasCredentials: boolean;
  connected: boolean;
  /** Waiting for the code Garmin sent. */
  needsCode: boolean;
  syncing: boolean;
  lastSync: string | null;
  error: string | null;
}

export interface GymSettings {
  /** Workouts a week that keep the streak going. */
  weeklyTarget: number;
  /** Flag an exercise after this many sessions without progress. */
  staleAfter: number;
  autoSync: boolean;
}

export interface GymState {
  settings: GymSettings;
  garmin: GarminStatus;
  days: GarminDay[];
  /** Monday to Sunday of this week. */
  week: Array<{ date: string; workouts: Array<{ name: string; type: string }> }>;
  thisWeek: number;
  /** Weeks in a row hitting the weekly target. */
  streak: number;
  active: Workout | null;
  recent: Workout[];
  templates: WorkoutTemplate[];
  exercises: Exercise[];
  overload: OverloadHint[];
  totals: { workouts: number; prs: number };
}

// ---------------------------------------------------------------- Restaurant + Market

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_NAMES: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };
/** 'both' = lunch or dinner; 'any' = any meal. */
export type RecipeMeal = MealSlot | 'both' | 'any';
export type Aisle = 'veg' | 'chilled' | 'bakery' | 'cupboard' | 'spices' | 'frozen' | 'drinks' | 'household' | 'other';

export const AISLES: Record<Aisle, { name: string; emoji: string }> = {
  veg: { name: 'Fruit & veg', emoji: '🥬' },
  chilled: { name: 'Dairy, eggs & chilled', emoji: '🧀' },
  bakery: { name: 'Bakery', emoji: '🥖' },
  cupboard: { name: 'Tins, jars & dry', emoji: '🥫' },
  spices: { name: 'Herbs, spices & oils', emoji: '🧂' },
  frozen: { name: 'Frozen', emoji: '🧊' },
  drinks: { name: 'Drinks', emoji: '🧃' },
  household: { name: 'Household', emoji: '🧻' },
  other: { name: 'Other', emoji: '🛍️' },
};
export const AISLE_ORDER: Aisle[] = ['veg', 'bakery', 'chilled', 'cupboard', 'spices', 'frozen', 'drinks', 'household', 'other'];

/** Per portion (recipes) or per 100 g (foods). */
export interface Macros { kcal: number; protein: number; carbs: number; fat: number; fibre: number }

export interface Food extends Macros {
  key: string;
  label: string;
  /** builtin: MA's own list; off: Open Food Facts; you: typed or corrected by you. */
  source: 'builtin' | 'off' | 'you';
  /** Grams in one (an onion, an egg…). */
  unitG: number | null;
}

export interface RecipeIngredient {
  id: number;
  line: string;
  qty: number | null;
  unit: string;
  name: string;
  /** Grams per batch at the recipe's own servings. */
  grams: number | null;
  gramsGuessed: boolean;
  aisle: Aisle;
  food: Food | null;
  /** Still being looked up in the food database. */
  pending: boolean;
}

export interface RecipeRating { id: number; rating: number; note: string; at: string }

export interface Recipe {
  id: number;
  name: string;
  url: string;
  image: string;
  servings: number;
  minutes: number | null;
  meal: RecipeMeal;
  steps: string[];
  notes: string;
  ingredients: RecipeIngredient[];
  /** Per portion. */
  macros: Macros;
  macrosFrom: 'you' | 'site' | 'ingredients';
  /** Ingredients that couldn't be counted (no food match or no amount). */
  uncounted: number;
  rating: number | null;
  ratings: RecipeRating[];
  lastPlanned: string | null;
  timesCooked: number;
  /** Taste score for suggestions. */
  score: number;
}

export interface FreezerItem { id: number; recipeId: number | null; name: string; portions: number; frozenOn: string; reserved: number; macros: Macros | null }

export interface PlanSlot {
  date: string;
  slot: MealSlot;
  recipeId: number | null;
  freezerId: number | null;
  /** Free text, e.g. "Out with friends". */
  note: string;
  name: string;
  macros: Macros | null;
  eaten: boolean;
  /** The batch for this meal has been cooked. */
  prepped: boolean;
}

export interface CookItem {
  recipeId: number;
  name: string;
  /** Portions the plan needs this week. */
  needed: number;
  /** Extra to freeze. */
  extra: number;
  servings: number;
  minutes: number | null;
  cookedAt: string | null;
  madePortions: number | null;
  days: string[];
}

export interface KitchenSettings { freezerLow: number }

export interface KitchenState {
  settings: KitchenSettings;
  week: string;
  days: Array<{ date: string; breakfast: PlanSlot; lunch: PlanSlot; dinner: PlanSlot; snack: PlanSlot; totals: Macros }>;
  cook: CookItem[];
  recipes: Recipe[];
  freezer: FreezerItem[];
  freezerPortions: number;
  lookingUp: number;
  planned: number;
}

export interface ShoppingItem {
  key: string;
  name: string;
  /** e.g. "450 g", "2", "1 tin + 200 g". */
  amount: string;
  aisle: Aisle;
  checked: boolean;
  /** Typed in yourself rather than from the plan. */
  extra: boolean;
  extraId: number | null;
  from: string[];
}

export interface PantryItem { key: string; name: string; aisle: Aisle }

export interface MarketState {
  week: string;
  items: ShoppingItem[];
  /** On the plan, but you said you already have them. */
  have: ShoppingItem[];
  pantry: PantryItem[];
  left: number;
}

// ---------------------------------------------------------------- food diary, body and goals

export interface LogEntry {
  id: number;
  date: string;
  meal: MealSlot;
  name: string;
  /** e.g. "150 g", "1 portion", "2 servings (30 g)". */
  amount: string;
  grams: number | null;
  servings: number | null;
  macros: Macros;
  kind: 'recipe' | 'food' | 'quick' | 'plan';
  recipeId: number | null;
  foodKey: string | null;
  /** Logged by ticking a planned meal. */
  fromPlan: boolean;
}

/** Something you can log: a recipe portion, a food per 100 g, or a packet from its barcode. */
export interface FoodHit {
  kind: 'recipe' | 'recent' | 'food';
  name: string;
  brand: string;
  recipeId: number | null;
  foodKey: string | null;
  /** Barcode or Open Food Facts code, for packets. */
  code: string | null;
  per100: Macros | null;
  /** One portion (recipes) or one serving (packets). */
  serving: { label: string; grams: number | null; macros: Macros } | null;
  /** For recents: the amount you had last time. */
  last: { grams: number | null; servings: number | null } | null;
}

export interface Targets extends Macros {
  /** Where the calories come from. */
  tdee: number;
  tdeeFrom: 'formula' | 'learned' | 'none';
  /** Which numbers you've set yourself. */
  custom: Array<keyof Macros>;
}

export interface DiaryDay {
  date: string;
  entries: LogEntry[];
  totals: Macros;
  targets: Targets | null;
  complete: boolean;
  /** On the meal plan but not ticked yet. */
  planned: Array<{ slot: MealSlot; name: string; macros: Macros | null }>;
  weight: number | null;
}

export type Activity = 'sedentary' | 'light' | 'moderate' | 'very';
export const ACTIVITY: Record<Activity, { name: string; how: string; factor: number }> = {
  sedentary: { name: 'Mostly sitting', how: 'Desk days, little walking, no training', factor: 1.2 },
  light: { name: 'Lightly active', how: 'Desk days but 7k+ steps, or training 1–3× a week', factor: 1.375 },
  moderate: { name: 'Active', how: 'Training 3–5× a week plus decent steps', factor: 1.55 },
  very: { name: 'Very active', how: 'Hard training 6–7× a week or an active job', factor: 1.725 },
};

export interface BodyProfile {
  sex: 'female' | 'male' | null;
  birthDate: string | null;
  heightCm: number | null;
  activity: Activity;
  /** Optional, %. Makes protein targets fairer. */
  bodyFat: number | null;
  custom: Partial<Macros>;
}

export type PhaseKind = 'cut' | 'bulk' | 'maintain';
export interface DietPhase {
  id: number;
  kind: PhaseKind;
  start: string;
  weeks: number;
  /** % of body weight per week (down for a cut, up for a bulk). */
  ratePct: number;
  startWeight: number | null;
  endedAt: string | null;
}

export interface WeightPoint { date: string; kg: number | null; trend: number | null; source: 'you' | 'garmin' | null }

export interface BodyState {
  profile: BodyProfile;
  /** What's still needed before MA can set targets. */
  missing: string[];
  phase: DietPhase | null;
  phaseWeek: number | null;
  phases: DietPhase[];
  weights: WeightPoint[];
  trend: number | null;
  /** kg per week: a straight line through the last 3 weeks of weigh-ins. */
  weeklyChange: number | null;
  formulaTdee: number | null;
  learned: { tdee: number; days: number; avgIntake: number } | null;
  targets: Targets | null;
  /** Chef Anna's read on how the phase is going. */
  advice: string[];
}

// ---------------------------------------------------------------- Garden (habits)

export type HabitPeriod = 'day' | 'week';
/** Habits that tick themselves from Garmin. */
export type HabitAuto = 'wake' | 'strength';
export const HABIT_AUTO: Record<HabitAuto, { name: string; emoji: string; how: string; period: HabitPeriod; target: number }> = {
  wake: { name: 'Wake up early', emoji: '⏰', how: 'Ticks itself when Garmin sees you up by your wake time', period: 'day', target: 1 },
  strength: { name: 'Strength training', emoji: '🏋🏾‍♀️', how: 'Counts strength sessions from Garmin (and ones logged at the Gym)', period: 'week', target: 3 },
};
export const MAX_HABITS = 5;
/** Minutes after the wake time that still count (alarms and Garmin aren't to-the-minute). */
export const WAKE_GRACE_MIN = 10;

export interface HabitDay {
  /** A date (daily habits) or the Monday of a week (weekly habits). */
  key: string;
  count: number;
  done: boolean;
  /** No data yet (e.g. Garmin hasn't synced), or before the habit started. */
  unknown: boolean;
  /** e.g. "Up 05:52". */
  detail: string | null;
}

export interface Habit {
  id: number;
  name: string;
  emoji: string;
  target: number;
  period: HabitPeriod;
  auto: HabitAuto | null;
  /** Wake habit: "06:00". */
  wakeBy: string | null;
  createdAt: string;
  /** Today (daily) or this week (weekly). */
  now: HabitDay;
  /** Oldest first: 14 days or 8 weeks, ending with now. */
  history: HabitDay[];
  streak: number;
  best: number;
  /** 0 seed … 6 tree, grows with the streak. */
  stage: number;
}

export interface GardenState {
  habits: Habit[];
  max: number;
  garmin: { connected: boolean; lastSync: string | null };
}
