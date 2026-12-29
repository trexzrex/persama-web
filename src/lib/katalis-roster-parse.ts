// Parse daftar hadir kelas (template "ABSENSI") dari PDF atau CSV/TSV menjadi
// daftar {nis, name}. Parsing PDF memakai koordinat teks (pdfjs via unpdf),
// bukan layout karakter, agar tahan terhadap perbedaan lebar kolom antar kelas.
// Aturan validasi mengikuti scripts/katalis-student-roster.py: NIS 6 digit,
// urut nomor berurutan, tanpa duplikat, dan total L/P tiap tabel cocok.
import { getDocumentProxy } from 'unpdf';

export type RosterStudent = { nis: string; name: string; schoolClass?: string };
function readClass(value: string) {
  const parts = /^X(I{0,3})[ .-]*([A-G])$/i.exec(value.trim());
  return parts && `X${parts[1]} ${parts[2]}`.toUpperCase();
}
export type RosterReport = {
  pages: number;
  attendanceTables: number;
  nonAttendancePages: number;
  studentRows: number;
  blankNisRows: number;
  malformedNisRows: number;
  malformedStudentRows: number;
  rowNumberErrors: number;
  wrappedNameLines: number;
  duplicateNisRows: number;
  tableTotalErrors: number;
  extractionFailures: number;
};
export type RosterParseResult = { students: RosterStudent[]; report: RosterReport };

const NIS = /^\d{6}$/;
const ORDINAL = /^\d{1,3}$/;
const LETTERS_ONLY = /^[A-Za-zÀ-ÖØ-öø-ÿ .,'’`-]+$/;
const UNSAFE_NAME = /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u;
const FOOTER = /JK\s*=\s*Jenis\s*Kelamin\s*\(\s*L\s*=\s*(\d{1,2})\s*[,;/]?\s*P\s*[=:]\s*(\d{1,2})\s*\)/i;
const TITLE = /DAFTAR HADIR KELAS/i;
const MAX_STUDENTS = 5000;
const MAX_PAGES = 200;

type Item = { str: string; x: number; y: number; w: number };

const emptyReport = (): RosterReport => ({
  pages: 0, attendanceTables: 0, nonAttendancePages: 0, studentRows: 0,
  blankNisRows: 0, malformedNisRows: 0, malformedStudentRows: 0,
  rowNumberErrors: 0, wrappedNameLines: 0, duplicateNisRows: 0,
  tableTotalErrors: 0, extractionFailures: 0,
});

// Broken report means the upload cannot establish roster completeness.
export function parseBlocked(report: RosterReport) {
  return report.studentRows === 0 || report.extractionFailures > 0 ||
    report.blankNisRows > 0 || report.malformedNisRows > 0 ||
    report.malformedStudentRows > 0 || report.rowNumberErrors > 0 ||
    report.duplicateNisRows > 0 || report.tableTotalErrors > 0;
}

function groupLines(items: Item[]) {
  const lines: { y: number; items: Item[] }[] = [];
  const sorted = items.filter(it => it.str.trim() !== '' || it.w > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  for (const it of sorted) {
    const line = lines.find(l => Math.abs(l.y - it.y) <= 1.2);
    if (line) line.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines;
}

function scanTableRegion(lines: { y: number; items: Item[] }[], report: RosterReport, students: RosterStudent[]) {
  const seen = new Set<string>();
  let lastOrdinal = 0;
  let previous: RosterStudent | null = null;
  let previousNameX = Number.POSITIVE_INFINITY;
  let genderL = 0;
  let genderP = 0;
  for (const line of lines) {
    const raw = line.items.filter(it => it.w > 0 || it.str.trim() !== '');
    // Some pages merge the NIS and the name into one text run
    // ("247054 AKRAM ILHAM"). Split the NIS prefix into its own cell.
    const cells: Item[] = [];
    for (const it of raw) {
      const merged = /^(0\d{5}|\d{6})\s+(\S.*)$/.exec(it.str);
      if (merged && LETTERS_ONLY.test(merged[2])) {
        const charWidth = it.w / it.str.length;
        cells.push({ str: merged[1], x: it.x, y: it.y, w: merged[1].length * charWidth });
        cells.push({ str: merged[2].trim(), x: it.x + (it.str.indexOf(merged[2]) * charWidth), y: it.y, w: merged[2].length * charWidth });
      } else {
        cells.push(it);
      }
    }
    if (cells.length === 0) continue;
    const footer = cells.map(it => it.str).join(' ').match(FOOTER);
    if (footer) {
      if (genderL !== Number(footer[1]) || genderP !== Number(footer[2])) {
        report.tableTotalErrors += 1;
      }
      // Reset per-table state; a page holds one table.
      lastOrdinal = 0;
      previous = null;
      previousNameX = Number.POSITIVE_INFINITY;
      genderL = 0;
      genderP = 0;
      continue;
    }
    const nisItem = cells.find(it => NIS.test(it.str));
    if (!nisItem) {
      // A continuation line: only letter fragments, either aligned with the
      // previous row's name column or completing a name-less pending row.
      // Right-hand form text sits far away in x.
      const nonEmpty = cells.filter(it => it.str.trim() !== '');
      const fragments = nonEmpty.filter(it => LETTERS_ONLY.test(it.str));
      if (previous && fragments.length > 0 && fragments.length === nonEmpty.length &&
          (fragments.every(it => Math.abs(it.x - previousNameX) <= 4) || previous.name === '')) {
        const addition = fragments.map(it => it.str.trim()).join(' ');
        previous.name = previous.name === '' ? addition : `${previous.name} ${addition}`.trim();
        report.wrappedNameLines += 1;
        continue;
      }
      previous = null;
      continue;
    }
    const nis = nisItem.str;
    const nisX = nisItem.x;
    const before = cells.filter(it => it.x < nisX - 1 && ORDINAL.test(it.str));
    const jk = cells.find(it => /^[LP]$/.test(it.str) && it.x > nisX);
    const jkX = jk ? jk.x : Number.POSITIVE_INFINITY;
    if (jk) {
      if (jk.str === 'L') genderL += 1;
      else genderP += 1;
    }
    const nameItems = cells.filter(it => it.str.trim() !== '' && it.x > nisX && it.x < jkX - 3 && LETTERS_ONLY.test(it.str));
    const name = nameItems.map(it => it.str.trim()).filter(Boolean).join(' ').replace(/ {2,}/g, ' ').trim();
    report.studentRows += 1;
    if (before.length === 0) {
      report.blankNisRows += 1;
      previous = null;
      continue;
    }
    const ordinal = Number(before[0].str);
    if (ordinal !== lastOrdinal + 1) report.rowNumberErrors += 1;
    lastOrdinal = ordinal;
    previousNameX = nameItems.length > 0 ? nameItems[0].x : Number.POSITIVE_INFINITY;
    if (name === '' && nameItems.length === 0) {
      // Name wrapped entirely onto the next line; the continuation handler
      // fills it in. The row stays pending until then.
      previous = { nis, name: '' };
      seen.add(nis);
      students.push(previous);
      continue;
    }
    if (!/[A-Za-z]/.test(name) || UNSAFE_NAME.test(name) || name.length > 120 || name !== name.trim()) {
      report.malformedStudentRows += 1;
      previous = null;
      continue;
    }
    if (seen.has(nis)) {
      report.duplicateNisRows += 1;
      previous = null;
      continue;
    }
    seen.add(nis);
    previous = { nis, name };
    students.push(previous);
  }
}

export async function parseRosterPdf(data: Uint8Array): Promise<RosterParseResult> {
  const report = emptyReport();
  const students: RosterStudent[] = [];
  let pdf;
  try {
    pdf = await getDocumentProxy(data);
  } catch {
    report.extractionFailures += 1;
    return { students, report };
  }
  report.pages = Math.min(pdf.numPages, MAX_PAGES);
  if (pdf.numPages > MAX_PAGES) report.extractionFailures += 1;
  for (let p = 1; p <= report.pages; p++) {
    let lines: { y: number; items: Item[] }[] = [];
    try {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      lines = groupLines(content.items.map(it => ({
        str: String((it as { str?: unknown }).str ?? ''),
        x: Number((it as { transform?: number[] }).transform?.[4] ?? 0),
        y: Number((it as { transform?: number[] }).transform?.[5] ?? 0),
        w: Number((it as { width?: unknown }).width ?? 0),
      })));
      void content;
    } catch {
      report.extractionFailures += 1;
      continue;
    }
    const text = lines.map(l => l.items.map(it => it.str).join(' ')).join('\n');
    if (!TITLE.test(text)) {
      report.nonAttendancePages += 1;
      continue;
    }
    report.attendanceTables += 1;
    // Region between the header row (Urut/NIS) and the JK footer.
    const headerIndex = lines.findIndex(l => l.items.some(it => /^NIS$/i.test(it.str.trim()) && it.w > 0));
    const footerIndex = lines.findIndex(l => FOOTER.test(l.items.map(it => it.str).join(' ')));
    const region = lines.slice(headerIndex >= 0 ? headerIndex + 1 : 0, footerIndex >= 0 ? footerIndex : lines.length);
    const start = students.length;
    scanTableRegion(region, report, students);
    const label = /DAFTAR HADIR KELAS\s*:?\s*(XI{0,3}[ .-]*[A-G])\b/i.exec(text)?.[1];
    const schoolClass = label && readClass(label);
    if (schoolClass) for (const row of students.slice(start)) row.schoolClass = schoolClass;
  }
  // A pending row whose continuation never arrived has no name to import.
  if (students.some(s => s.name === '')) report.malformedStudentRows += 1;
  return { students, report };
}

export async function parseRosterExcel(bytes: Uint8Array) {
  const { readSheet } = await import('read-excel-file/node');
  const data = await readSheet(Buffer.from(bytes), 1);
  return parseRosterRows(data.map(row => row.map(value => String(value ?? '').trim()))
    .filter(row => row.some(Boolean)));
}

// CSV/TSV fallback: header row with NIS and NAMA columns (Indonesian or English).
export function parseRosterCsv(text: string): RosterParseResult {
  const report = emptyReport();
  const students: RosterStudent[] = [];
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(row => row.trim() !== '');
  if (rows.length === 0 || rows.length > MAX_STUDENTS + 10) {
    report.extractionFailures += 1;
    return { students, report };
  }
  const delimiter = rows[0].includes('\t') ? '\t' : rows[0].split(';').length > rows[0].split(',').length ? ';' : ',';
  // Split respecting double-quoted cells; commas/semicolons inside quotes stay.
  const split = (row: string) => {
    const cells: string[] = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < row.length; i++) {
      const char = row[i];
      if (quoted) {
        if (char === '"' && row[i + 1] === '"') { current += '"'; i += 1; }
        else if (char === '"') quoted = false;
        else current += char;
      } else if (char === '"') {
        quoted = true;
      } else if (char === delimiter) {
        cells.push(current.trim()); current = '';
      } else {
        current += char;
      }
    }
    cells.push(current.trim());
    return cells;
  };
  return parseRosterRows(rows.map(split));
}

export function parseRosterRows(rows: string[][]): RosterParseResult {
  const report = emptyReport();
  const students: RosterStudent[] = [];
  if (!rows.length || rows.length > MAX_STUDENTS + 10) {
    report.extractionFailures += 1;
    return { students, report };
  }
  const header = rows[0].map(cell => cell.toUpperCase());
  const nisIndex = header.findIndex(h => h === 'NIS');
  const classIndex = header.indexOf('KELAS');
  const nameIndex = header.findIndex(h => h === 'NAMA' || h === 'NAMA SISWA' || h === 'NAMA LENGKAP' || h === 'NAME');
  if (nisIndex < 0 || nameIndex < 0) {
    report.extractionFailures += 1;
    return { students, report };
  }
  const seen = new Set<string>();
  for (const cells of rows.slice(1)) {
    report.studentRows += 1;
    const nis = cells[nisIndex] ?? '';
    const name = (cells[nameIndex] ?? '').replace(/ {2,}/g, ' ').trim();
    if (!NIS.test(nis)) {
      report.malformedNisRows += 1;
      continue;
    }
    if (!/[A-Za-z]/.test(name) || /[\r\n]/.test(name) || UNSAFE_NAME.test(name) || name.length > 120 || name !== name.trim()) {
      report.malformedStudentRows += 1;
      continue;
    }
    if (seen.has(nis)) {
      report.duplicateNisRows += 1;
      continue;
    }
    seen.add(nis);
    const value = cells[classIndex]?.trim();
    const schoolClass = value && readClass(value);
    if (value && !schoolClass) { report.malformedStudentRows++; continue; }
    students.push({ nis, name, ...(schoolClass && { schoolClass }) });
  }
  return { students, report };
}
