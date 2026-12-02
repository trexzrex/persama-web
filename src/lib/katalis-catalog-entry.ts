import { hasCatalogDescription, HIDDEN_KATALIS_SLUG, isCalendarDate, isHttpsUrl, isKatalisSlug } from './katalis-catalog-fields';
import { APPLICATION_SLUG } from './katalis-local';
import { openRegistrationDeadline } from './katalis-registration-policy';

type Entry = {
  slug?: string | null; title?: string | null; category?: string | null; summary?: string | null;
  description?: string | null; organizer?: string | null; requirements?: string | null; fee?: string | null;
  sourceUrl?: string | null; registrationMode?: string | null; registrationUrl?: string | null;
  registrationDeadline?: string | null; _status?: string | null; applicationDeadline?: string | null; applicationReviewer?: unknown;
  attendanceStages?: { name?: string | null; date?: string | null }[] | null;
};

export function projectCatalogEntry(entry: Entry, mode: { application: boolean; registration: boolean }) {
  if (entry.slug === HIDDEN_KATALIS_SLUG || (!mode.application && entry.slug === APPLICATION_SLUG) || !isKatalisSlug(entry.slug) ||
      !hasCatalogDescription(entry) ||
      !isCalendarDate(entry.registrationDeadline) || !isHttpsUrl(entry.sourceUrl) ||
      (entry.registrationMode !== 'mandiri' && entry.registrationMode !== 'sekolah') ||
      (entry.registrationMode === 'mandiri' && !isHttpsUrl(entry.registrationUrl))) return null;

  const stages = entry.attendanceStages;
  if (!Array.isArray(stages) || stages.length === 0 || stages.length > 30) return null;
  const attendanceStages: { name: string; date: string | null }[] = [];
  for (const stage of stages) {
    if (!stage || typeof stage.name !== 'string') return null;
    const date = stage.date == null || stage.date === '' ? null : stage.date;
    if (date !== null && !isCalendarDate(date)) return null;
    attendanceStages.push({ name: stage.name, date });
  }

  const applicationDeadline = mode.registration ? openRegistrationDeadline({ ...entry, attendanceStages }) : null;
  return {
    slug: entry.slug, title: entry.title, category: entry.category, summary: entry.summary, description: entry.description,
    organizer: entry.organizer, requirements: entry.requirements, fee: entry.fee ?? null, sourceUrl: entry.sourceUrl,
    registrationMode: entry.registrationMode, registrationUrl: entry.registrationMode === 'mandiri' ? entry.registrationUrl ?? null : null,
    registrationDeadline: entry.registrationDeadline, attendanceStages, ...(applicationDeadline ? { applicationDeadline } : {}),
  };
}
