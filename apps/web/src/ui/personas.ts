import type { BuildingId } from '@ma/shared';

/** The mini Anna who runs each building, and what's coming there (from SPEC.md §4). */
export const PERSONAS: Record<BuildingId, { role: string; greeting: string; coming: string[] }> = {
  'clock-tower': {
    role: 'Timekeeper Anna',
    greeting: "Every minute has a home here. Let's give tomorrow a shape.",
    coming: ['iCloud + both Outlooks in one view', 'Duplicates merged automatically', 'Add events that land in Apple Calendar', 'Morning vs evening planning experiment'],
  },
  hq: {
    role: 'Agent Anna',
    greeting: 'Your missions for today, should you choose to accept them.',
    coming: ["Today's missions with your top 3 starred", 'Quick capture by voice or text', 'Going undercover: focus timer that switches on your Mac and iPhone Focus'],
  },
  'town-hall': {
    role: 'Mayor Anna',
    greeting: 'This whole city is your dream life, block by block.',
    coming: ['Discovery Quest: find what you truly want', 'Dream Life Profile', 'Goals with a why and a scene', '12-week sprints + Sunday review'],
  },
  'news-studio': {
    role: 'Anchor Anna',
    greeting: "Good morning, MiniAnnapolis! Here's what's happening in your world.",
    coming: ['A fresh audio broadcast every morning', 'Your day, projects and wins', 'UK & world, AI and comp-neuro news', 'Dispatch from the Future', 'Thumbs up or down to tune the stories'],
  },
  radio: {
    role: 'DJ Anna',
    greeting: "You're listening to MA FM, the soundtrack of your main-character era.",
    coming: ['Your Spotify playlists', 'Chick Flick FM: 90s and 2000s movie songs', 'Keeps playing while you walk around the city'],
  },
  bedroom: {
    role: 'Dreamer Anna',
    greeting: 'Fall asleep in the feeling of the wish fulfilled.',
    coming: ['Day review + revision, with an optional journal', 'Sleep visualisations in your own voice', 'Bedtime for the 6am wake-up, with Sleep Focus on Mac & iPhone'],
  },
  'post-office': {
    role: 'Postmistress Anna',
    greeting: "I've sorted the post. Only the important letters made it to your desk.",
    coming: ['iCloud + personal + uni email triage', 'Needs-reply list and drafts', 'People you owe a WhatsApp/Instagram reply'],
  },
  restaurant: {
    role: 'Chef Anna',
    greeting: 'Veggie, high protein, high fibre, and ready in no time.',
    coming: ['A food diary: breakfast, lunch, dinner and snacks, with barcode scanning', 'Daily calorie, protein and fibre targets for your cut or bulk', 'Targets that learn what you really burn from your weigh-ins', 'Recipes from a link or typed in, with macros per portion', 'A mix-and-match meal plan, batch cooking and a freezer'],
  },
  market: {
    role: 'Shopkeeper Anna',
    greeting: "Tell me what's in the cupboard and I'll only list what you need.",
    coming: ['Shopping list from the meal plan, scaled and merged', 'Grouped by aisle', 'A pantry so you only buy what you need'],
  },
  gym: {
    role: 'Coach Anna',
    greeting: 'Consistency beats intensity. Show up, and I will track the rest.',
    coming: ['Saved workouts with last time\'s numbers filled in', 'Garmin sync: workouts, sleep, HRV and steps', 'Alerts when an exercise needs progressive overload', 'Weekly streaks, PRs and Athlete XP'],
  },
  library: {
    role: 'Librarian Anna',
    greeting: 'Every book, paper and film you love — and what to read next.',
    coming: ['Goodreads shelves + reviews', 'Obsidian to-read list', 'Paper suggestions → added to Obsidian', 'Film, show and podcast picks'],
  },
  bank: {
    role: 'Banker Anna',
    greeting: 'Money is energy. Let us watch it flow in.',
    coming: ['Budget and spending', 'Savings and dream-purchase funds', 'nquant revenue tracking'],
  },
  garden: {
    role: 'Gardener Anna',
    greeting: 'Small daily habits become a whole garden.',
    coming: ['Up to 5 habits, each a plant that grows with its streak', 'Any rhythm: every day, x times a day or x times a week', 'Habits that tick themselves from Garmin: waking up early and strength sessions'],
  },
  university: { role: 'Professor Anna', greeting: 'Curiosity is a superpower.', coming: ['Courses and research projects', 'AI / comp-neuro reading queue'] },
  spa: { role: 'Wellness Anna', greeting: 'Rest is productive.', coming: ['Sleep, mood and energy', 'Cycle tracking', 'Water and supplements'] },
  apartment: { role: 'Homebody Anna', greeting: 'A calm home, a calm mind.', coming: ['Chores and cleaning rota', 'Bills and appointments'] },
  airport: { role: 'Pilot Anna', greeting: 'Where to next?', coming: ['Trips and bucket list', 'Travel fund'] },
  'dream-cinema': { role: 'Director Anna', greeting: 'Speak your dream life and I will put it on the big screen.', coming: ['Voice → narrated dream-life stories', 'Illustrated scenes'] },
  temple: { role: 'Monk Anna', greeting: 'Break the habit of being your old self.', coming: ['Guided meditations and breathwork', 'Old self vs new self journaling'] },
  observatory: { role: 'Astronomer Anna', greeting: 'Every version of your life already exists out there.', coming: ['Slides (mental images)', 'Importance meter', 'Pendulum tracker'] },
  mirrors: { role: 'Mirror Anna', greeting: 'I AM.', coming: ['Affirmations and I AM statements', 'Future-self letters'] },
  gallery: { role: 'Curator Anna', greeting: 'Your vision, framed.', coming: ['Vision board'] },
  archive: { role: 'Archivist Anna', greeting: 'Proof that it works — every last bit of it.', coming: ['Synchronicities and wins', 'Manifestations that came true'] },
  'wishing-well': { role: 'Wishing Anna', greeting: 'What are you grateful for today?', coming: ['Daily gratitude'] },
};
