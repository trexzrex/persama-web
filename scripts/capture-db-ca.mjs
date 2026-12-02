import { readFile, writeFile } from 'node:fs/promises';
import { Client } from 'pg';
import { homedir } from 'node:os';
import { join } from 'node:path';

const env = Object.fromEntries((await readFile(join(homedir(), 'OneDrive/Documents/VIBECODING/webpersama/.env'), 'utf8'))
  .split(/\r?\n/).filter(line => /^[A-Z0-9_]+=/.test(line))
  .map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).replace(/^"|"$/g, '')]));
const uri = env.DATABASE_URI_DIRECT;
const url = new URL(uri);

const db = new Client({ connectionString: uri, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000 });
await db.connect();
const cert = db.connection.stream.getPeerCertificate(true);
let root = cert;
const seen = new Set();
while (root?.issuerCertificate && root.issuerCertificate.fingerprint !== root.fingerprint && !seen.has(root.issuerCertificate.fingerprint)) {
  seen.add(root.issuerCertificate.fingerprint);
  root = root.issuerCertificate;
}
console.log('leaf', cert.subject?.CN, 'sans', String(cert.subjectaltname).slice(0, 100));
console.log('root', root.subject?.CN, 'issuer', root.issuer?.CN, 'self', root.subject?.CN === root.issuer?.CN);
if (!root.subject?.CN || root.subject?.CN !== root.issuer?.CN) throw new Error('no self-signed root');
if (!String(cert.subjectaltname).split(', ').includes(`DNS:${url.hostname}`)) throw new Error('leaf does not match host');
if (process.argv.includes('--write')) {
  const pem = `-----BEGIN CERTIFICATE-----\n${root.raw.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  const target = join(process.env.LOCALAPPDATA, 'Temp/opencode/supabase-prod-ca-2021.crt');
  await writeFile(target, pem, 'ascii');
  console.log('written', pem.length);
}
await db.end();
