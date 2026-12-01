const fixtureDatabase = "postgresql://katalis_fixture@127.0.0.1:55431/katalis_catalog_test?sslmode=disable";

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
