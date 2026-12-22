// Shared domain types and the building registry for MiniAnnapolis.

export type District = 'productivity' | 'manifestation';
export type Phase = 1 | 2 | 3 | 4;

export type BuildingId =
  | 'clock-tower'
  | 'hq'
  | 'town-hall'
  | 'news-studio'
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
  bedroom: { id: 'bedroom', name: 'Bedroom', emoji: '🛏️', district: 'manifestation', phase: 1, tagline: 'Revision, affirmations and sleep visualisation', onPhone: true },
  'post-office': { id: 'post-office', name: 'Post Office', emoji: '📮', district: 'productivity', phase: 2, tagline: 'Email triage and people to reply to', onPhone: true },
  restaurant: { id: 'restaurant', name: 'Restaurant', emoji: '🍳', district: 'productivity', phase: 2, tagline: 'Meal prep plans, recipes and freezer', onPhone: false },
  market: { id: 'market', name: 'Market', emoji: '🛒', district: 'productivity', phase: 2, tagline: 'Shopping list minus what you have', onPhone: true },
  gym: { id: 'gym', name: 'Gym', emoji: '🏋️', district: 'productivity', phase: 2, tagline: 'Garmin, progressive overload, streaks', onPhone: true },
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
