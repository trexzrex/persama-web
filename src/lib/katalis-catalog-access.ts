import { timingSafeEqual } from 'node:crypto';

export function productionCatalogEnabled(env = process.env) {
  return env.NODE_ENV === 'production' && env.VERCEL_ENV === 'production' && /^[a-f0-9]{64}$/.test(env.KATALIS_CATALOG_TOKEN ?? '');
}

export function authorizeCatalog(authorization: string | null, env = process.env) {
  const token = env.KATALIS_CATALOG_TOKEN;
  if (!token || !productionCatalogEnabled(env) || !authorization || !/^Bearer [a-f0-9]{64}$/.test(authorization)) return false;
  return timingSafeEqual(Buffer.from(authorization.slice(7)), Buffer.from(token));
}
