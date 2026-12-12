import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// Students who have never changed their password keep using the NIS.
// Passwords created here are stored as scrypt hashes; the NIS itself is never stored.
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

const SCRYPT_N = 32768;
const SCRYPT_r = 8;
const SCRYPT_p = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const HASH_PATTERN = /^scrypt\$(32768)\$(8)\$(1)\$([0-9a-f]{32})\$([0-9a-f]{128})$/;
// Hashes from the retired optional-password release are not used. Accounts that
// still carry one keep signing in with the NIS, exactly as before this release.
const LEGACY_HASH = /^[0-9a-f]{32}:[0-9a-f]{64}$/;

export function isNewPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= PASSWORD_MIN && value.length <= PASSWORD_MAX &&
    !/[\p{Cc}]/u.test(value);
}

export function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N, r: SCRYPT_r, p: SCRYPT_p, maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_r}$${SCRYPT_p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function usesPassword(stored: string | null | undefined) {
  return typeof stored === 'string' && HASH_PATTERN.test(stored);
}

export function verifyPassword(stored: string | null | undefined, nis: string, provided: string) {
  if (typeof stored !== 'string' || stored === '' || LEGACY_HASH.test(stored)) return provided === nis;
  const match = HASH_PATTERN.exec(stored);
  if (!match) return false;
  const expected = Buffer.from(match[5], 'hex');
  try {
    const actual = scryptSync(provided, Buffer.from(match[4], 'hex'), expected.length, {
      N: Number(match[1]), r: Number(match[2]), p: Number(match[3]), maxmem: SCRYPT_MAXMEM,
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
