// Manual check: parse the local attendance PDF and compare aggregate counts
// with scripts/katalis-student-roster.py output. Writes aggregate numbers only.
import { readFile } from 'node:fs/promises';
import { parseRosterPdf, parseBlocked } from '../src/lib/katalis-roster-parse.ts';

const buffer = await readFile(process.argv[2]);
const { students, report } = await parseRosterPdf(new Uint8Array(buffer));
console.log(JSON.stringify({ report, uniqueNis: new Set(students.map(s => s.nis)).size, blocked: parseBlocked(report), emptyNames: students.filter(s => !s.name).length }));if (process.argv[3]) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(process.argv[3], students.map(s => JSON.stringify(s)).join('\n'), 'utf8');
}
