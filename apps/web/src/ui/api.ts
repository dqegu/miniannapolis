import type { GardenState, Habit, HabitAuto, HabitPeriod, BodyProfile, BodyState, DiaryDay, FoodHit, PhaseKind, Food, KitchenSettings, KitchenState, Macros, MarketState, MealSlot, Recipe, RecipeMeal, Exercise, ExerciseKind, GarminStatus, GymSettings, GymState, Workout, WorkoutTemplate, NotificationsState, Profile, RoutineId, BedroomSettings, BedroomState, DayReview, ReviewAnswer, SleepVisualisation, NewsEpisode, NewsSettings, NewsState, CaptureItem, FocusSession, HQSettings, HQState, Mission, Friend, NewFriend, RadioSettings, CalendarResponse, DayPlan, DreamProfile, Goal, MANotification, NewCalendarEvent, NewGoal, PlanStats, ProfileDraft, QuestAnswers, Sprint, TownHallState, WeekReview, WeeklyAction } from '@ma/shared';

const BASE = import.meta.env.VITE_API_URL ?? '/api';

export async function fetchNotifications(): Promise<MANotification[]> {
  try {
    const r = await fetch(`${BASE}/notifications`);
    if (!r.ok) return [];
    return (await r.json()) as MANotification[];
  } catch {
    return []; // Server not running: the city still works offline.
  }
}

export async function markSeen(id: number): Promise<void> {
  try {
    await fetch(`${BASE}/notifications/${id}/seen`, { method: 'POST' });
  } catch {
    /* offline */
  }
}

// ---------------------------------------------------------------- Clock Tower

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${r.status})`);
  return body as T;
}

export const getCalendar = (from: Date, to: Date) =>
  json<CalendarResponse>(`/calendar?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`);
export const syncCalendar = () => json<{ ok: true }>('/calendar/sync', { method: 'POST' });
export const addEvent = (e: NewCalendarEvent) => json<{ ok: true }>('/calendar/events', { method: 'POST', body: JSON.stringify(e) });
export const deleteEvent = (href: string) => json<{ ok: true }>(`/calendar/events?href=${encodeURIComponent(href)}`, { method: 'DELETE' });

export const getPlan = (date: string) => json<DayPlan>(`/plans/${date}`);
export const savePlan = (date: string, plan: Partial<DayPlan> & { ritual?: boolean }) =>
  json<DayPlan>(`/plans/${date}`, { method: 'PUT', body: JSON.stringify(plan) });
export const getPlanStats = () => json<PlanStats>('/plans/stats');

// ---------------------------------------------------------------- Town Hall

const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const getTownHall = () => json<TownHallState>('/townhall');
export const saveProfile = (p: Partial<DreamProfile>) => json<DreamProfile>('/townhall/profile', put(p));
export const saveQuestStep = (step: string, answers: Record<string, string>) => json<QuestAnswers>(`/townhall/quest/${step}`, put(answers));
export const draftProfile = () => json<ProfileDraft>('/townhall/quest/draft', { method: 'POST' });
export const createGoal = (g: NewGoal) => json<Goal>('/goals', post(g));
export const updateGoal = (id: number, g: Partial<Goal>) => json<Goal>(`/goals/${id}`, put(g));
export const deleteGoal = (id: number) => json<{ ok: true }>(`/goals/${id}`, { method: 'DELETE' });
export const createSprint = (start: string, goalIds: number[]) => json<Sprint>('/sprints', post({ start, goalIds }));
export const updateSprint = (id: number, p: { goalIds?: number[]; end?: string; start?: string }) => json<Sprint>(`/sprints/${id}`, put(p));
export const createAction = (a: Partial<WeeklyAction>) => json<WeeklyAction>('/actions', post(a));
export const updateAction = (id: number, a: Partial<WeeklyAction>) => json<WeeklyAction>(`/actions/${id}`, put(a));
export const deleteAction = (id: number) => json<{ ok: true }>(`/actions/${id}`, { method: 'DELETE' });
export const saveReview = (sprintId: number, week: number, r: Partial<WeekReview>) => json<WeekReview>(`/reviews/${sprintId}/${week}`, put(r));

// ---------------------------------------------------------------- Radio Station

export const getRadio = () => json<RadioSettings>('/radio');
export const setRadioPlaylist = (link: string) =>
  json<RadioSettings>('/radio/playlist', { method: 'PUT', body: JSON.stringify({ link }) });

// ---------------------------------------------------------------- Friends

export const getFriends = () => json<Friend[]>('/friends');
export const createFriend = (f: NewFriend) => json<Friend>('/friends', { method: 'POST', body: JSON.stringify(f) });
export const updateFriend = (id: string, f: Partial<NewFriend>) =>
  json<Friend>(`/friends/${id}`, { method: 'PUT', body: JSON.stringify(f) });
export const deleteFriend = (id: string) => json<{ ok: true }>(`/friends/${id}`, { method: 'DELETE' });

// ---------------------------------------------------------------- HQ

export const getHQ = (date?: string) => json<HQState>(`/hq${date ? `?date=${date}` : ''}`);
export const getSession = () => json<{ session: FocusSession | null; lastSession: FocusSession | null }>('/hq/session');
export const startSession = (p: { missionId?: number | null; minutes: number; title?: string }) => json<FocusSession>('/hq/session', post(p));
export const stopSession = () => json<FocusSession | null>('/hq/session', { method: 'DELETE' });
export const createMission = (m: Partial<Mission>) => json<Mission>('/missions', post(m));
export const updateMission = (id: number, m: Partial<Mission>) => json<Mission>(`/missions/${id}`, put(m));
export const deleteMission = (id: number) => json<{ ok: true }>(`/missions/${id}`, { method: 'DELETE' });
export const reorderMissions = (ids: number[]) => json<{ ok: true }>('/missions/reorder', post({ ids }));
export const rolloverMission = (id: number, to: 'today' | 'sprint' | 'drop') => json<{ ok: true }>(`/missions/${id}/rollover`, post({ to }));
export const saveHQSettings = (s: Partial<HQSettings>) => json<HQSettings>('/hq/settings', put(s));
export const testShortcut = (which: 'on' | 'off') => json<{ ok: true }>('/hq/shortcut-test', post({ which }));
export const captureText = (text: string) => json<CaptureItem>('/hq/inbox', post({ text }));
export async function captureVoice(audio: Blob, transcript: string): Promise<CaptureItem> {
  const r = await fetch(`${BASE}/hq/inbox/voice?text=${encodeURIComponent(transcript.slice(0, 1500))}`, {
    method: 'POST', body: audio, headers: { 'Content-Type': audio.type || 'audio/webm' },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Upload failed (${r.status})`);
  return body as CaptureItem;
}
export const updateCapture = (id: number, text: string) => json<{ ok: true }>(`/hq/inbox/${id}`, put({ text }));
export const deleteCapture = (id: number) => json<{ ok: true }>(`/hq/inbox/${id}`, { method: 'DELETE' });
export const captureToMission = (id: number) => json<Mission>(`/hq/inbox/${id}/mission`, { method: 'POST' });
/** Audio URLs from the server are /api-relative. */
export const apiUrl = (path: string) => path.replace(/^\/api/, BASE);

// ---------------------------------------------------------------- News Studio

export const getNews = () => json<NewsState>('/news');
export const getNewsEpisode = (date: string) => json<NewsEpisode>(`/news/${date}`);
export const generateNews = () => json<NewsEpisode>('/news/generate', { method: 'POST' });
export const saveNewsSettings = (s: Partial<NewsSettings> & { placeName?: string }) => json<NewsSettings>('/news/settings', put(s));
export const previewNewsVoice = (p: { engine: 'anna' | 'mac'; voice?: string; rate?: number }) => json<{ audio: string }>('/news/preview', post(p));
export const voteNews = (storyId: string, vote: 1 | -1 | 0) => json<{ ok: true }>('/news/vote', post({ storyId, vote }));
export async function saveVoiceSample(wav: Blob, text: string) {
  const r = await fetch(`${BASE}/voice/sample?text=${encodeURIComponent(text)}`, { method: 'POST', body: wav, headers: { 'Content-Type': 'audio/wav' } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Upload failed (${r.status})`);
  return body as { refText: string; recordedAt: string; durationSec: number };
}
export const deleteVoiceSample = () => json<{ ok: true }>('/voice/sample', { method: 'DELETE' });
export const voiceSampleUrl = () => `${BASE}/voice/sample?t=${Date.now()}`;

// ---------------------------------------------------------------- Bedroom

export const getBedroom = () => json<BedroomState>('/bedroom');
export const saveDayReview = (date: string, p: { rating?: number | null; answers?: ReviewAnswer[]; journal?: string; done?: boolean }) => json<DayReview>(`/bedroom/review/${date}`, put(p));
export const reflectOnDay = (date: string) => json<DayReview>(`/bedroom/review/${date}/reflect`, { method: 'POST' });
export const moveToTomorrow = (date: string, id: number) => json<{ ok: true }>(`/bedroom/review/${date}/move/${id}`, { method: 'POST' });
export const makeVisualisation = (theme?: string) => json<SleepVisualisation>('/bedroom/visualisation', post({ theme }));
export const getVisualisation = (date: string) => json<SleepVisualisation>(`/bedroom/visualisation/${date}`);
export const saveBedroomSettings = (s: Partial<BedroomSettings>) => json<BedroomSettings>('/bedroom/settings', put(s));
export const goToBed = () => json<{ ok: true }>('/bedroom/in-bed', { method: 'POST' });
export const undoBed = () => json<{ ok: true }>('/bedroom/in-bed', { method: 'DELETE' });
export const testSleepShortcut = (which: 'on' | 'off') => json<{ ok: true }>(`/bedroom/shortcut/${which}`, { method: 'POST' });

// ---------------------------------------------------------------- 🔔 routines, notifications & levels

export const getRoutines = () => json<NotificationsState>('/routines');
export const checkRoutine = (itemId: number, done: boolean) => json<{ ok: true }>('/routines/check', post({ itemId, done }));
export const addRoutineItem = (routine: RoutineId, title: string) => json<{ ok: true }>('/routines/items', post({ routine, title }));
export const renameRoutineItem = (id: number, title: string) => json<{ ok: true }>(`/routines/items/${id}`, put({ title }));
export const moveRoutineItem = (id: number, dir: -1 | 1) => json<{ ok: true }>(`/routines/items/${id}/move`, post({ dir }));
export const deleteRoutineItem = (id: number) => json<{ ok: true }>(`/routines/items/${id}`, { method: 'DELETE' });
export const markAllSeen = () => json<{ ok: true }>('/notifications/seen-all', { method: 'POST' });
export const getProfile = () => json<Profile>('/profile');
/** Tell MA something happened that it can't see itself (pressing play), for routines and XP. */
export const logActivity = (kind: 'broadcast' | 'visualisation', ref: string) => {
  json('/activity', post({ kind, ref })).then(() => window.dispatchEvent(new Event('ma-progress'))).catch(() => undefined);
};
/** Something happened that may change routines or XP: refresh the 🔔 and Lv buttons. */
export const progressChanged = () => window.dispatchEvent(new Event('ma-progress'));

// ---------------------------------------------------------------- Gym

export const getGym = () => json<GymState>('/gym');
export const saveGymSettings = (s: Partial<GymSettings>) => json<GymSettings>('/gym/settings', put(s));
export const createExercise = (name: string, kind: ExerciseKind) => json<Exercise>('/gym/exercises', post({ name, kind }));
export const updateExercise = (id: number, p: { name?: string; kind?: ExerciseKind; increment?: number }) => json<{ ok: true }>(`/gym/exercises/${id}`, put(p));
export const saveTemplate = (id: number | null, p: { name?: string; exercises?: Array<{ exerciseId: number; sets: number; reps: number }> }) =>
  json<WorkoutTemplate>(id ? `/gym/templates/${id}` : '/gym/templates', id ? put(p) : post(p));
export const deleteTemplate = (id: number) => json<{ ok: true }>(`/gym/templates/${id}`, { method: 'DELETE' });
export const startWorkout = (p: { templateId?: number; name?: string }) => json<Workout>('/gym/workouts', post(p));
export const logQuickWorkout = (p: { name: string; type: string; minutes?: number; date?: string }) => json<Workout>('/gym/workouts/quick', post(p));
export const getWorkout = (id: number) => json<Workout>(`/gym/workouts/${id}`);
export const updateWorkout = (id: number, p: { name?: string; notes?: string; date?: string }) => json<{ ok: true }>(`/gym/workouts/${id}`, put(p));
export const deleteWorkout = (id: number) => json<{ ok: true }>(`/gym/workouts/${id}`, { method: 'DELETE' });
export const finishWorkout = (id: number) => json<Workout>(`/gym/workouts/${id}/finish`, { method: 'POST' });
export const discardWorkout = (id: number) => json<{ ok: true }>(`/gym/workouts/${id}/discard`, { method: 'POST' });
export const templateFromWorkout = (id: number, name?: string) => json<WorkoutTemplate>(`/gym/workouts/${id}/template`, post({ name }));
export const addWorkoutExercise = (id: number, p: { exerciseId?: number; name?: string; kind?: ExerciseKind }) => json<{ ok: true }>(`/gym/workouts/${id}/exercises`, post(p));
export const removeWorkoutExercise = (id: number, exerciseId: number) => json<{ ok: true }>(`/gym/workouts/${id}/exercises/${exerciseId}`, { method: 'DELETE' });
export const addSet = (id: number, exerciseId: number) => json<{ ok: true }>(`/gym/workouts/${id}/exercises/${exerciseId}/sets`, { method: 'POST' });
export const updateSet = (id: number, p: { reps?: number | null; weight?: number | null; seconds?: number | null; done?: boolean }) => json<{ ok: true }>(`/gym/sets/${id}`, put(p));
export const deleteSet = (id: number) => json<{ ok: true }>(`/gym/sets/${id}`, { method: 'DELETE' });
export const garminConnect = () => json<GarminStatus>('/gym/garmin/connect', { method: 'POST' });
export const garminCode = (code: string) => json<GarminStatus>('/gym/garmin/code', post({ code }));
export const garminSync = () => json<GarminStatus>('/gym/garmin/sync', { method: 'POST' });
export const garminDisconnect = () => json<{ ok: true }>('/gym/garmin', { method: 'DELETE' });

export interface ClaudeUsage {
  month: string; total: number; autoNews: boolean; autoVisualise: boolean;
  byFeature: Array<{ feature: string; calls: number; cost: number; auto: number }>;
  recent: Array<{ at: string; feature: string; input: number; output: number; cost: number; auto: boolean }>;
}
export const getClaudeUsage = () => json<ClaudeUsage>('/claude-usage');

// ---------------------------------------------------------------- Restaurant + Market

type Ok = { ok: true };
const wq = (week?: string) => (week ? `?week=${week}` : '');
export const getKitchen = (week?: string) => json<KitchenState>(`/kitchen${wq(week)}`);
export const saveKitchenSettings = (s: Partial<KitchenSettings>) => json<KitchenSettings>('/kitchen/settings', put(s));
export interface RecipeDraft { name?: string; servings?: number; minutes?: number | null; meal?: RecipeMeal; ingredients?: string; steps?: string; notes?: string; url?: string; macros?: Macros | null }
export const createRecipe = (r: RecipeDraft) => json<Recipe>('/kitchen/recipes', post(r));
export const importRecipe = (url: string) => json<Recipe>('/kitchen/recipes/import', post({ url }));
export const saveRecipe = (id: number, r: RecipeDraft) => json<Recipe>(`/kitchen/recipes/${id}`, put(r));
export const deleteRecipe = (id: number) => json<Ok>(`/kitchen/recipes/${id}`, { method: 'DELETE' });
export const rateRecipe = (id: number, rating: number, note: string) => json<Recipe>(`/kitchen/recipes/${id}/rate`, post({ rating, note }));
export const deleteRating = (id: number) => json<Ok>(`/kitchen/ratings/${id}`, { method: 'DELETE' });
export const updateIngredient = (id: number, p: { grams?: number | null; name?: string }) => json<Recipe>(`/kitchen/ingredients/${id}`, put(p));
export const saveFood = (f: Partial<Food> & { key: string }) => json<Ok>('/kitchen/foods', put(f));
export const retryFood = (key: string) => json<Ok>('/kitchen/foods/retry', post({ key }));
export const setSlot = (date: string, slot: MealSlot, p: { recipeId?: number; freezerId?: number; note?: string; clear?: boolean }) => json<Ok>(`/kitchen/plan/${date}/${slot}`, put(p));
export const setEaten = (date: string, slot: MealSlot, eaten: boolean) => json<Ok>(`/kitchen/plan/${date}/${slot}/eaten`, post({ eaten }));
export const copyWeek = (from: string, to: string) => json<Ok>('/kitchen/plan/copy', post({ from, to }));
export const setCookExtra = (week: string, recipeId: number, extra: number) => json<Ok>(`/kitchen/cook/${week}/${recipeId}`, put({ extra }));
export const markCooked = (week: string, recipeId: number, made?: number) => json<Ok>(`/kitchen/cook/${week}/${recipeId}`, post(made ? { made } : {}));
export const undoCooked = (week: string, recipeId: number) => json<Ok>(`/kitchen/cook/${week}/${recipeId}`, { method: 'DELETE' });
export const addFreezer = (p: { name?: string; portions: number; recipeId?: number }) => json<Ok>('/kitchen/freezer', post(p));
export const updateFreezer = (id: number, p: { portions?: number; name?: string }) => json<Ok>(`/kitchen/freezer/${id}`, put(p));
export const deleteFreezer = (id: number) => json<Ok>(`/kitchen/freezer/${id}`, { method: 'DELETE' });
export const getMarket = (week?: string) => json<MarketState>(`/market${wq(week)}`);
export const checkShopItem = (week: string, key: string, checked: boolean) => json<Ok>('/market/check', post({ week, key, checked }));
export const addShopExtra = (week: string, name: string) => json<Ok>('/market/extras', post({ week, name }));
export const deleteShopExtra = (id: number) => json<Ok>(`/market/extras/${id}`, { method: 'DELETE' });
export const addPantry = (p: { key?: string; name: string; aisle?: string }) => json<Ok>('/market/pantry', post(p));
export const removePantry = (key: string) => json<Ok>('/market/pantry', { method: 'DELETE', body: JSON.stringify({ key }) });
export const finishShop = (week: string) => json<Ok>('/market/finish', post({ week }));

// ---------------------------------------------------------------- food diary, body and goals

export const getDiary = (date?: string) => json<DiaryDay>(`/diary${date ? `?date=${date}` : ''}`);
export interface LogInput { date: string; meal: MealSlot; recipeId?: number; foodKey?: string; code?: string; grams?: number; servings?: number; name?: string; macros?: Partial<Macros> }
export const logFood = (p: LogInput) => json<DiaryDay>('/diary', post(p));
export const updateLog = (id: number, p: { grams?: number; servings?: number; meal?: MealSlot; macros?: Partial<Macros>; name?: string }) => json<DiaryDay>(`/diary/${id}`, put(p));
export const deleteLog = (id: number) => json<Ok>(`/diary/${id}`, { method: 'DELETE' });
export const copyMeal = (from: string, to: string, meal?: MealSlot) => json<DiaryDay>('/diary/copy', post({ from, to, meal }));
export const setDayComplete = (date: string, complete: boolean | null) => json<Ok>('/diary/complete', post({ date, complete }));
export const recentFoods = (meal?: MealSlot) => json<FoodHit[]>(`/foods/recent${meal ? `?meal=${meal}` : ''}`);
export const searchFoods = (q: string) => json<FoodHit[]>(`/foods/search?q=${encodeURIComponent(q)}`);
export const searchFoodsOnline = (q: string) => json<FoodHit[]>(`/foods/online?q=${encodeURIComponent(q)}`);
export const lookupBarcode = (code: string) => json<FoodHit>(`/foods/barcode/${encodeURIComponent(code)}`);
export const getBody = () => json<BodyState>('/body');
export const saveBodyProfile = (p: Partial<Omit<BodyProfile, 'custom'>> & { custom?: Partial<Record<keyof Macros, number | null>> }) => json<BodyProfile>('/body/profile', put(p));
export const logWeight = (date: string, kg: number) => json<Ok>('/body/weight', post({ date, kg }));
export const deleteWeight = (date: string) => json<Ok>(`/body/weight/${date}`, { method: 'DELETE' });
export const startPhase = (p: { kind: PhaseKind; weeks: number; ratePct: number; start?: string }) => json<Ok>('/body/phase', post(p));
export const endPhase = () => json<Ok>('/body/phase/end', { method: 'POST' });

// ---------------------------------------------------------------- Garden (habits)

export interface HabitDraft { name?: string; emoji?: string; target?: number; period?: HabitPeriod; auto?: HabitAuto; wakeBy?: string }
export const getGarden = () => json<GardenState>('/garden');
export const createHabit = (h: HabitDraft) => json<Habit>('/garden/habits', post(h));
export const updateHabit = (id: number, h: HabitDraft) => json<Habit>(`/garden/habits/${id}`, put(h));
export const removeHabit = (id: number) => json<Ok>(`/garden/habits/${id}`, { method: 'DELETE' });
export const moveHabit = (id: number, dir: -1 | 1) => json<Ok>(`/garden/habits/${id}/move`, post({ dir }));
export const tickHabit = (id: number, delta: 1 | -1, date?: string) => json<Habit>(`/garden/habits/${id}/tick`, post({ delta, date }));
