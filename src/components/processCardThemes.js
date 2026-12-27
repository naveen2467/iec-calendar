const PROCESS_CARD_THEMES = [
  {
    card: 'border-sky-200 bg-gradient-to-br from-sky-50 to-white',
    goal: 'bg-sky-100 text-sky-900',
    progress: 'bg-sky-500'
  },
  {
    card: 'border-emerald-200 bg-gradient-to-br from-emerald-50 to-white',
    goal: 'bg-emerald-100 text-emerald-900',
    progress: 'bg-emerald-500'
  },
  {
    card: 'border-violet-200 bg-gradient-to-br from-violet-50 to-white',
    goal: 'bg-violet-100 text-violet-900',
    progress: 'bg-violet-500'
  },
  {
    card: 'border-amber-200 bg-gradient-to-br from-amber-50 to-white',
    goal: 'bg-amber-100 text-amber-950',
    progress: 'bg-amber-500'
  },
  {
    card: 'border-rose-200 bg-gradient-to-br from-rose-50 to-white',
    goal: 'bg-rose-100 text-rose-900',
    progress: 'bg-rose-500'
  },
  {
    card: 'border-cyan-200 bg-gradient-to-br from-cyan-50 to-white',
    goal: 'bg-cyan-100 text-cyan-900',
    progress: 'bg-cyan-500'
  }
];

export function getProcessCardTheme(processId) {
  const hash = [...processId].reduce((total, character) => total + character.charCodeAt(0), 0);
  return PROCESS_CARD_THEMES[hash % PROCESS_CARD_THEMES.length];
}
