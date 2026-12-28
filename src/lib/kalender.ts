import { createHash } from 'node:crypto'
import { studentConfig } from './katalis-student-access'
import { studentPool } from './katalis-student-store'

const settings = studentConfig()
export const enabled = Boolean(settings)
function db() {
  if (!settings) throw Error('Kalender tidak aktif')
  return studentPool(settings)
}
type Period = { start: string; end: string; label: string }
type Event = Period & { exams?: boolean; grades?: string[]; classLetters?: string }
type Group = { id: string; grade: string; group: string; periods: Period[] }
type Draft = { agenda: Event[]; gasal: Group[]; genap: Group[] }
type State = { revision: number; draft: Draft; published: Draft; version: number }
const empty = (): Draft => ({ agenda: [], gasal: [], genap: [] })

export async function loadCalendar() {
  const { rows } = await db().query<State>('SELECT revision, version, draft, published FROM katalis_private.calendar WHERE id=1')
  if (!rows[0]) throw Error('Kalender tidak tersedia')
  return rows[0]
}

export async function publishedCalendar() {
  const { rows } = await db().query('SELECT version, published FROM katalis_private.calendar WHERE id=1')
  if (!rows[0]) throw Error('Kalender tidak tersedia')
  return rows[0]
}

async function importCalendar(input: Buffer, draft: Draft) {
  // Only restore reviewed school documents on an exact match. Never infer merged cells from a changed layout.
  const digest = createHash('sha256').update(input).digest('hex')
  const { rows } = await db().query('SELECT fingerprints ->> $1::text AS kind, originals -> (fingerprints ->> $1::text) AS items FROM katalis_private.calendar WHERE id=1', [digest])
  const { kind, items } = rows[0]
  if (kind === 'gasal' || kind === 'genap' || kind === 'agenda') {
    draft[kind as keyof Draft] = items
    return
  }
  if (input.readUInt32LE(0) !== 0x04034b50) throw Error('Dokumen belum diverifikasi')
  const { readSheet } = await import('read-excel-file/node')
  const [header, ...data] = await readSheet(input, 1)
  if (header?.join('|') !== 'Mulai|Selesai|Kegiatan|Ujian|Tingkat|Kelas' || !data.length || data.length > 500) throw Error('Format tidak sesuai')
  const date = (v: unknown) => v instanceof Date ? v.toISOString().slice(0,10) : String(v)
  draft.agenda = data.map(([start,end,label,exam,grades,letters]) => {
    if (typeof label !== 'string' || (exam && exam !== 'Ya' && exam !== 'Tidak')) throw Error('Agenda tidak valid')
    return { start: date(start), end: date(end ?? start), label, exams: exam === 'Ya', grades: grades ? String(grades).split(',') : [], classLetters: String(letters ?? '') }
  })
}

function validDate(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
}

function normalize(e: Event): Event {
  const label = e.label.trim()
  const grades = e.grades?.map(g => g.trim()).sort()
  const letters = e.classLetters?.trim().toUpperCase()
  if (!validDate(e.start) || !validDate(e.end) || e.start < '2026-06-01' || e.end > '2027-07-05' || e.start > e.end ||
      !label || label.length > 160 || /[\p{Cc}\p{Bidi_Control}]/u.test(label) || grades?.some(g => !['X','XI','XII','XIII'].includes(g)) ||
      (letters && !/^[A-G]{1,7}$/.test(letters))) throw Error('Agenda tidak valid')
  return { start: e.start, end: e.end, label, exams: e.exams || undefined, grades: grades?.length ? grades : undefined, classLetters: letters || undefined }
}

export async function changeCalendar(form: FormData, input?: Buffer) {
  const action = form.get('action')
  const revision = form.get('revision')
  const state = await loadCalendar()
  if (String(state.revision) !== revision) throw Error('Draf berubah')
  const draft = state.draft
  if (action === 'import' && input && input.length <= 2_000_000) {
    await importCalendar(input, draft)
  } else if (action === 'save' || action === 'delete') {
    const index = Number(form.get('index'))
    if (!form.has('index') || !Number.isInteger(index) || index < -1 || index >= draft.agenda.length) throw Error('Indeks salah')
    if (action === 'delete') {
      if (index < 0 || !form.has('confirm')) throw Error('Konfirmasi hapus')
      draft.agenda.splice(index, 1)
    } else {
      const start = String(form.get('start'))
      draft.agenda[index === -1 ? draft.agenda.length : index] = {
        start, end: String(form.get('end') || start), label: String(form.get('label') || ''),
        grades: form.getAll('grade').map(String), classLetters: String(form.get('letters') || ''), exams: form.has('exam'),
      }
    }
  } else if (action === 'reset' && form.has('confirm')) state.draft = empty()
  else if (action === 'restore' && form.has('confirm')) state.draft = state.published
  else if (action === 'publish' && form.has('confirm')) {
    if (!draft.agenda.length || draft.gasal.length !== 50 || draft.genap.length !== 40) throw Error('Draf belum lengkap')
    state.version = state.revision + 1
  } else throw Error('Tindakan tidak valid')
  state.draft.agenda = state.draft.agenda.map(normalize).sort((a,b) => a.start.localeCompare(b.start))
  const keys = state.draft.agenda.map(e => JSON.stringify(e))
  if (keys.length > 500 || new Set(keys).size !== keys.length) throw Error('Agenda ganda atau terlalu banyak')
  const result = await db().query(`UPDATE katalis_private.calendar SET draft=$1::jsonb,
    published=CASE WHEN $2 THEN $1::jsonb ELSE published END, version=$3, revision=revision+1, updated_at=now()
    WHERE id=1 AND revision=$4`, [JSON.stringify(state.draft), action === 'publish', state.version, state.revision])
  if (!result.rowCount) throw Error('Draf berubah')
}
