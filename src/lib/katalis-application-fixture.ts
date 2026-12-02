export const APPLICATION_DEADLINE = '2099-01-05';
export const APPLICATION_ORGANIZER_DEADLINE = '2099-01-10';
export const APPLICATION_STAGES = [
  { name: 'Penyisihan Uji', date: '2099-01-15' },
  { name: 'Final Uji', date: '2099-01-16' },
];

export const APPLICATION_GROUPS = ['uji-a', 'uji-b', 'uji-c'] as const;
export type ApplicationGroup = (typeof APPLICATION_GROUPS)[number];
export function isApplicationGroup(value: unknown): value is ApplicationGroup {
  return APPLICATION_GROUPS.some(group => group === value);
}

type Stage = { name: string; date: string | null };
type Outcome = 'conflict' | 'unknown' | 'clear';
type StageResult = Stage & { outcome: Outcome; reason: 'lab' | 'uncovered' | 'missing-date' | 'no-conflict' };
export type ScheduleResult = { outcome: Outcome; stages: StageResult[] };
export const APPLICATION_SCHEDULE_REVISION = 'fixture-v1';

// Coverage and lab days are synthetic; no missing day implies clearance.
const coverage: Record<ApplicationGroup, Readonly<Record<string, 'clear' | 'lab'>>> = {
  'uji-a': { '2099-01-15': 'clear', '2099-01-16': 'clear' },
  'uji-b': { '2099-01-15': 'lab' },
  'uji-c': {},
};

export function hasCanonicalStages(stages: Stage[]) {
  return stages.length === APPLICATION_STAGES.length && APPLICATION_STAGES.every((expected, index) =>
    stages[index].name === expected.name && stages[index].date === expected.date);
}

export function evaluateFixtureSchedule(group: ApplicationGroup, stages: Stage[]): ScheduleResult {
  const results = stages.map((stage): StageResult => {
    if (!stage.date) return { ...stage, outcome: 'unknown', reason: 'missing-date' };
    switch (coverage[group][stage.date]) {
      case 'lab': return { ...stage, outcome: 'conflict', reason: 'lab' };
      case 'clear': return { ...stage, outcome: 'clear', reason: 'no-conflict' };
      default: return { ...stage, outcome: 'unknown', reason: 'uncovered' };
    }
  });
  const outcome = results.some(result => result.outcome === 'conflict') ? 'conflict'
    : !hasCanonicalStages(stages) || results.some(result => result.outcome === 'unknown') ? 'unknown' : 'clear';
  return { outcome, stages: results };
}
