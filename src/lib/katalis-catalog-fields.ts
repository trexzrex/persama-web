const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
const slugFormat = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const exampleSlugs = ['tantangan-inovasi-kimia', 'tantangan-poster-sains'];
export const HIDDEN_KATALIS_SLUG = 'oktan-itb-2027';

export function isKatalisSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 80 && value === value.trim() && slugFormat.test(value) && !exampleSlugs.includes(value);
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !dateFormat.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false;
  const url = URL.parse(value);
  return Boolean(url && url.protocol === 'https:' && !url.username && !url.password);
}

export function hasCatalogDescription(entry: {
  title?: unknown; category?: unknown; summary?: unknown; description?: unknown; organizer?: unknown; requirements?: unknown;
}) {
  return [entry.title, entry.category, entry.summary, entry.description, entry.organizer, entry.requirements]
    .every(value => typeof value === 'string' && Boolean(value.trim()));
}
