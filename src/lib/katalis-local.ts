const fixtureDatabase = "postgresql://katalis_fixture@127.0.0.1:55431/katalis_catalog_test?sslmode=disable";
export const APPLICATION_DATABASE = "postgresql://katalis_fixture@127.0.0.1:55431/katalis_application_test?sslmode=disable";
export const APPLICATION_ORIGIN = "http://127.0.0.1:3117";
export const APPLICATION_SLUG = "uji-pengajuan-sekolah";

export function applicationEnabled(env = process.env) {
  return env.KATALIS_LOCAL_APPLICATION === "1" && env.KATALIS_LOCAL_STUDENT === "1" &&
    env.NODE_ENV === "development" && !env.VERCEL_ENV && !env.VERCEL &&
    env.KATALIS_LOCAL_CATALOG !== "1" && env.KATALIS_STUDENT_LIVE !== "1" &&
    env.DATABASE_URI === APPLICATION_DATABASE;
}

// Production test flow for the real /akun routes. Kept separate from
// applicationEnabled() so the public catalog is never put in application mode.
export function applicationLiveEnabled(env = process.env) {
  return env.KATALIS_APPLICATION_TEST === "1" && env.NODE_ENV === "production" &&
    env.VERCEL_ENV === "production" && env.KATALIS_STUDENT_LIVE === "1" &&
    env.KATALIS_LOCAL_APPLICATION !== "1";
}

export function applicationRequestAllowed(request: Request) {
  const origin = new URL(request.url).origin;
  const host = request.headers.get("host");
  if (applicationLiveEnabled()) {
    return origin === "https://persama.my.id" && host === "persama.my.id";
  }
  // NextURL normalizes 127.0.0.1 to localhost; binding to 0.0.0.0 makes it
  // report that address too. The Host header still has to be loopback.
  if (host === null) return origin === APPLICATION_ORIGIN;
  const loopbackHost = host === "127.0.0.1:3117" || host === "localhost:3117";
  return loopbackHost && (origin === APPLICATION_ORIGIN || origin === "http://localhost:3117" ||
    origin === "http://0.0.0.0:3117");
}

// An explicit test run must never fall back to the regular database or storage.
export function catalogEnabled() {
  if (process.env.KATALIS_LOCAL_CATALOG !== "1") return false;
  if (process.env.NODE_ENV !== "development") {
    throw new Error("KATALIS_LOCAL_CATALOG hanya bisa dipakai dalam mode development.");
  }
  if (process.env.DATABASE_URI !== fixtureDatabase) {
    throw new Error("DATABASE_URI harus menunjuk ke database uji katalis_catalog_test di 127.0.0.1:55431.");
  }
  return true;
}
