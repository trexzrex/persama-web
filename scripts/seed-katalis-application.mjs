import { registerHooks } from 'node:module';

// Native TypeScript loading avoids the Payload CLI's tsx/undici collision on Windows.
const root = new URL('../', import.meta.url).href;
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.startsWith(root) && !context.parentURL.includes('/node_modules/') &&
      /^\.\.?\//.test(specifier) && !/\.(?:[cm]?[jt]s|tsx|json)$/.test(specifier)) {
    return next(`${specifier}.ts`, context);
  }
  return next(specifier, context);
} });

await import('./seed-katalis-application.mts');
