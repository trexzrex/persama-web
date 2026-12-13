import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

function rosterKey(key: string) {
  return Buffer.from(hkdfSync('sha256', Buffer.from(key, 'hex'), '', 'katalis-roster-nis-v1', 32));
}

export function encryptNis(key: string, digest: string, nis: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', rosterKey(key), nonce);
  cipher.setAAD(Buffer.from(digest, 'hex'));
  const value = Buffer.concat([cipher.update(nis, 'ascii'), cipher.final()]);
  return `v1.${Buffer.concat([nonce, cipher.getAuthTag(), value]).toString('base64url')}`;
}

export function decryptNis(key: string, digest: string, encrypted: string | null) {
  if (!encrypted || !/^v1\.[A-Za-z0-9_-]{39,64}$/.test(encrypted)) return null;
  const value = Buffer.from(encrypted.slice(3), 'base64url');
  try {
    const decipher = createDecipheriv('aes-256-gcm', rosterKey(key), value.subarray(0, 12));
    decipher.setAAD(Buffer.from(digest, 'hex'));
    decipher.setAuthTag(value.subarray(12, 28));
    const nis = Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString('utf8');
    return /^[0-9]{1,20}$/.test(nis) ? nis : null;
  } catch {
    return null;
  }
}
