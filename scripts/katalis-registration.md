# KATALIS school registration: migration and operation

## Release order

1. Rehearse on a dedicated database with synthetic accounts. Confirm `public.users`, `public.katalis_lomba`, `public._katalis_lomba_v`, `public.katalis_lomba_attendance_stages`, and the existing `katalis_private.student` and `katalis_private.session` tables already exist. `DATABASE_URI` and `KATALIS_STUDENT_DATABASE_URI` must point to the **same database**. Use the existing verified-TLS session connection for the student pool.
2. Before releasing the new Webpersama code, the release owner backs up the target database and applies this migration **once**, with a verified-TLS `psql` connection configured via the environment or a service file. Use a role that can alter the catalog and owns (or will transfer ownership of) the new private receipt table. The student pool role must be able to read the relevant catalog and user rows, lock the catalog rows, and select/insert receipts under RLS. The standard setup uses the existing database owner; a separate role needs explicit grants and RLS policies. Keep `katalis_private` out of Supabase's exposed schemas.

   ```sh
   psql -X -v ON_ERROR_STOP=1 -f scripts/katalis-registration.sql
   ```

   SQL runs in one transaction. If it hits the lock timeout, stop and retry in a quiet window. Do not run a Payload schema push or use `src/migrations/` for this change. The migration does not seed, open, delete, or relabel contests or students.
3. Release Webpersama with its existing Production catalog and student settings (`KATALIS_CATALOG_TOKEN`, `KATALIS_PUBLISHER_ID`, `KATALIS_STUDENT_LIVE=1`, `KATALIS_STUDENT_TOKEN`, `KATALIS_STUDENT_KEY`, `KATALIS_STUDENT_DATABASE_URI`, `KATALIS_STUDENT_DB_CA`). Release the separate KATALIS frontend against the canonical `https://persama.my.id` origin. Keep the student bearer token on the KATALIS server. The new route is disabled on Preview and in local fixture modes. The old `/api/katalis/v1/pengajuan` remains fixture-only; NIS-as-both-fields sign-in is unchanged.
4. Leave `KATALIS_REGISTRATION_INTAKE` unset in the initial Production release. Before opening, establish a school-approved way to verify the student for registration beyond NIS-only login. Verify no marked test students or their sessions can authenticate, and neither `uji-pengajuan-sekolah` nor `oktan-itb-2027` can accept applications. Confirm Preview and superseded deployments cannot write to Production admin identities. Do not enable intake or store student receipts before these checks pass.
5. Once intake is approved, in **Lomba KATALIS**, for a verified official contest on **Lewat sekolah**, select an existing admin as **Admin peninjau pengajuan**. Enter a future **Tenggat pengajuan lewat sekolah (WITA)** as `YYYY-MM-DDTHH:mm`, on or before the organizer's deadline date. Verify all required attendance stages and publish. A pending draft has no effect. The public catalog exposes `applicationDeadline` only while open. `oktan-itb-2027` is omitted from the catalog and blocked for registration; existing data remains in Payload.
6. The assigned account reads receipts under **Pengajuan KATALIS** (`/admin/pendaftaran-katalis`). Check name, group, received time, and the stored result, including changes to published stages. A receipt does not grant school approval. In hosted builds, `Users` edits are self-only, account deletion and public reset/unlock are disabled, and unlocked admins can still edit their own accounts. Use trusted operator procedures for recovery or deletion.

## Request contract

`POST /api/katalis/v1/pendaftaran` requires `Authorization: Bearer <student service token>` and `Content-Type: application/json`. Status: `{action:"status",slug,session}`. Submit: `{action:"submit",slug,session,name,group,result,scheduleRevision}`. The trusted KATALIS server calculates `result` from the ordered published `attendanceStages`; each date entry includes `name`, `date` (calendar date or `null`), `status`, and `reason`. Use `null` for unavailable schedule revisions. Actual UTF-8 body limit: 32 KiB.

Success replies: `open` with WITA `deadline`, or `received` with `receipt` containing only `group`, `receivedAt` (UTC ISO string), `result`, and `scheduleRevision`. Other HTTP 200 statuses: `closed`, `invalid`, `invalid-fields`, `changed`. Fetch fresh stages and recompute on `changed`. Service disabled/wrong host/wrong credential returns 404; storage errors return 503. Replies are `no-store`. Retries return the first receipt for the active student and contest, including after closure. Contest deletion with receipts is blocked by the foreign key; close or unpublish instead.

To close a contest, publish with its internal deadline cleared and leave its reviewer assigned if they still need to read receipts. To reassign access, publish a new reviewer. For an application rollback, close intake first and leave the additive schema and receipts in place.

## Local verification

Run unit tests with `node --no-warnings --test tests/katalis-registration.test.mjs`. For the transaction test, create an **empty disposable** `katalis_registration_test` database on a separate PostgreSQL instance bound to `127.0.0.1:55438`. The test-only `katalis_registration_test` login must own the DB, be able to create a role, and be able to log in locally without a password. Set `KATALIS_RUN_REGISTRATION_PG_TEST=1`, then run `node --no-warnings --test tests/katalis-registration-postgres.test.mjs`. Re-create that disposable DB before each run. No production environment file is needed for either test.
