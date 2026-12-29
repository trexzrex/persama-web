import { hasCatalogDescription, HIDDEN_KATALIS_SLUG, isCalendarDate, isHttpsUrl, isKatalisSlug } from './katalis-catalog-fields';
import { APPLICATION_SLUG } from './katalis-local';
import { STUDENT_PROOF } from './katalis-student-access';

const groupFormat = /^(?:X-[A-G]|XI-[A-F]|XII-[A-G]|XIII-[A-E])[12]$/;
const unsafeText = /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u;
const deadlineFormat = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;

type Outcome = 'clear' | 'conflict' | 'unknown';
type Stage = { name: string; date: string | null };
type StageResult = Stage & { status: Outcome; reason: string };
export type RegistrationResult = { status: Outcome; dates: StageResult[] };
export type RegistrationReceipt = { group: string; receivedAt: string; result: RegistrationResult; scheduleRevision: string | null };
export type RegistrationDecision = 'pending' | 'approved';
export type RegistrationListItem = { slug: string; title: string; decision: RegistrationDecision; receivedAt: Date };
export type RegistrationReply = { status: 'open'; deadline: string; officialName: string } |
  { status: 'received'; receipt: RegistrationReceipt; decision?: RegistrationDecision } |
  { status: 'listed'; entries: RegistrationListItem[] } |
  { status: 'closed' | 'invalid' | 'invalid-fields' | 'changed' | 'name-missing' };
export type RegistrationEnvelope = { session: string } & (
  { action: 'list' } | { slug: string; action: 'status' } |
  { slug: string; action: 'submit'; submission: ReturnType<typeof parseSubmission> }
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max && Boolean(value.trim()) && !unsafeText.test(value);
}

export function validOfficialName(value: unknown): value is string {
  return text(value, 120) && value === value.trim() && /\p{L}/u.test(value);
}

function isOutcome(value: unknown): value is Outcome {
  return value === 'clear' || value === 'conflict' || value === 'unknown';
}

export function registrationSlug(value: unknown): value is string {
  return isKatalisSlug(value) && value !== HIDDEN_KATALIS_SLUG && value !== APPLICATION_SLUG;
}

export function parseSubmission(body: Record<string, unknown>) {
  const { group, scheduleRevision, result } = body;
  if (typeof group !== 'string' || !groupFormat.test(group) || group !== group.trim() ||
      !(scheduleRevision === null || text(scheduleRevision, 120)) || !isRecord(result) || !isOutcome(result.status) ||
      !Array.isArray(result.dates) || result.dates.length === 0 || result.dates.length > 30) return null;

  const dates: StageResult[] = [];
  for (const stage of result.dates) {
    if (!isRecord(stage) || !text(stage.name, 100) || !(stage.date === null || isCalendarDate(stage.date)) ||
        !isOutcome(stage.status) || !text(stage.reason, 500)) return null;
    dates.push({ name: stage.name, date: stage.date, status: stage.status, reason: stage.reason });
  }
  return { group, scheduleRevision, result: { status: result.status, dates } };
}

export function registrationEnvelope(value: unknown): RegistrationEnvelope | 'invalid' | 'invalid-fields' {
  if (!isRecord(value)) return 'invalid-fields';
  const { action, slug } = value;
  const { session } = value;
  const validSession = typeof session === 'string' && session.length === 64 && STUDENT_PROOF.test(session);
  if (action === 'list') return validSession ? { action, session } : 'invalid';
  if (!registrationSlug(slug) || (action !== 'status' && action !== 'submit')) return 'invalid-fields';
  if (!validSession) return 'invalid';
  return action === 'status' ? { action, slug, session } : { action, slug, session, submission: parseSubmission(value) };
}

export function validRegistrationDeadline(value: unknown): value is string {
  return typeof value === 'string' && value.length === 16 && deadlineFormat.test(value) && isCalendarDate(value.slice(0, 10));
}

export function registrationStageList(value: unknown): value is Stage[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 30 && value.every(stage =>
    isRecord(stage) && text(stage.name, 100) && (stage.date === null || isCalendarDate(stage.date)),
  );
}

export function matchingRegistrationStages(stages: Stage[], result: RegistrationResult) {
  return stages.length === result.dates.length && stages.every((stage, index) =>
    stage.name === result.dates[index].name && stage.date === result.dates[index].date,
  );
}

export function registrationReviewerId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}

type OpeningFields = {
  slug?: unknown; sourceUrl?: unknown; _status?: unknown; registrationMode?: unknown; registrationDeadline?: unknown;
  applicationDeadline?: unknown; applicationReviewer?: unknown; attendanceStages?: unknown;
  title?: unknown; category?: unknown; summary?: unknown; description?: unknown; organizer?: unknown; requirements?: unknown;
};

export function registrationSettingError(entry: Pick<OpeningFields,
  'slug' | 'registrationMode' | 'registrationDeadline' | 'applicationDeadline' | 'applicationReviewer'>) {
  const { applicationDeadline, registrationDeadline } = entry;
  if (applicationDeadline == null || applicationDeadline === '') return null;
  const deadlineError = (message: string) => ({ field: 'applicationDeadline', message });
  if (!registrationSlug(entry.slug) || entry.registrationMode !== 'sekolah') {
    return deadlineError('Tenggat internal hanya untuk lomba resmi lewat sekolah.');
  }
  if (!validRegistrationDeadline(applicationDeadline)) return deadlineError('Gunakan YYYY-MM-DDTHH:mm dalam WITA.');
  if (!isCalendarDate(registrationDeadline) || applicationDeadline.slice(0, 10) > registrationDeadline) {
    return deadlineError('Tenggat internal tidak boleh melewati tanggal tenggat penyelenggara.');
  }
  if (!registrationReviewerId(entry.applicationReviewer)) return { field: 'applicationReviewer', message: 'Pilih akun admin peninjau.' };
  return null;
}

export function openRegistrationDeadline(entry: OpeningFields, now = Date.now()) {
  const { applicationDeadline } = entry;
  if (entry._status !== 'published' || !hasCatalogDescription(entry) || !isHttpsUrl(entry.sourceUrl) ||
      !validRegistrationDeadline(applicationDeadline) || registrationSettingError(entry) ||
      !registrationStageList(entry.attendanceStages)) return null;
  return Date.parse(`${applicationDeadline}:00+08:00`) > now ? applicationDeadline : null;
}
