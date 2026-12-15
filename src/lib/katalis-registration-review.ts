import type { DatabaseAdapter } from 'payload';

import { registrationReviewerId, type RegistrationDecision, type RegistrationResult } from './katalis-registration-policy';

type Pool = DatabaseAdapter['pool'];
type User = { id: string | number; collection?: string } | null | undefined;
const PAGE_SIZE = 20;
const assigned = 'contest.application_reviewer_id = $1 AND EXISTS (SELECT 1 FROM public.users WHERE id = $1)';
const receiptIdFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const reviewRevisionFormat = /^[0-9a-f]{64}$/;
const stages = `(SELECT COALESCE(jsonb_agg(jsonb_build_object('name', name, 'date', NULLIF(date, '')) ORDER BY _order, id), '[]')
                 FROM public.katalis_lomba_attendance_stages WHERE _parent_id = contest.id)`;
const reviewRevision = `encode(sha256(convert_to(jsonb_build_array(contest.slug, contest.title, contest._status,
    contest.application_deadline, extract(epoch FROM contest.updated_at), ${stages})::text, 'UTF8')), 'hex')`;

export function validRegistrationReceiptId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && receiptIdFormat.test(value);
}

export function validReviewRevision(value: unknown): value is string {
  return typeof value === 'string' && value.length === 64 && reviewRevisionFormat.test(value);
}

export async function registrationApprove(pool: Pool, user: User, receiptId: unknown, revision: unknown) {
  if (user?.collection !== 'users' || !registrationReviewerId(user.id) || !validRegistrationReceiptId(receiptId) ||
      !validReviewRevision(revision)) return 'unavailable';

  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    // First lock the parent against reassignment and stage edits. Then read
    // the stages in a fresh statement in case a stage write held that lock.
    const { rows: [contest] } = await client.query<{ id: number }>(`
      SELECT contest.id FROM public.katalis_lomba AS contest
      JOIN katalis_private.registration_receipt AS receipt ON receipt.contest_id = contest.id
      WHERE ${assigned} AND receipt.id = $2 FOR SHARE OF contest`, [user.id, receiptId]);
    const outcome = contest ? await save(contest.id, user.id, receiptId, revision) : 'unavailable';
    await client.query('COMMIT');
    return outcome;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  async function save(contestId: number, reviewerId: string | number, receipt: string, reviewed: string) {
    const { rows: [current] } = await client.query<{ revision: string; approved: boolean }>(`
      SELECT ${reviewRevision} AS revision, receipt.approved_at IS NOT NULL AS approved
      FROM public.katalis_lomba AS contest JOIN katalis_private.registration_receipt AS receipt ON receipt.contest_id = contest.id
      WHERE contest.id = $1 AND receipt.id = $2 FOR UPDATE OF receipt`, [contestId, receipt]);
    if (!current) return 'unavailable';
    if (current.approved) return 'approved';
    if (current.revision !== reviewed) return 'changed';
    await client.query(`UPDATE katalis_private.registration_receipt
      SET approved_at = clock_timestamp(), approved_by = $1 WHERE id = $2`, [reviewerId, receipt]);
    return 'approved';
  }
}

export async function registrationReviewer(pool: Pool, user: User) {
  if (user?.collection !== 'users' || !registrationReviewerId(user.id)) return false;
  const { rowCount } = await pool.query(`SELECT 1 FROM public.katalis_lomba AS contest WHERE ${assigned} LIMIT 1`, [user.id]);
  return Boolean(rowCount);
}

type ReviewRow = {
  id: string; contest: string; name: string; group: string; result: RegistrationResult; decision: RegistrationDecision;
  receivedAt: string; scheduleRevision: string | null; stagesChanged: boolean; contestRevised: boolean;
  reviewRevision: string | null; currentStages: { name: string; date: string | null }[] | null;
};

export async function registrationReview(pool: Pool, user: User, page: number, decisions: boolean, queue: RegistrationDecision = 'pending') {
  if (user?.collection !== 'users' || !registrationReviewerId(user.id)) return null;
  // Check assignment in the same statement that reads PII, so reassignment
  // cannot mix permission from one snapshot with data from another snapshot.
  const { rows: [view] } = await pool.query<{ receipts: ReviewRow[] }>(`
    WITH assigned AS MATERIALIZED (SELECT id, slug, title, _status, application_deadline, updated_at
      FROM public.katalis_lomba AS contest WHERE ${assigned}),
    page AS (
       SELECT receipt.id, contest.title AS contest, receipt.full_name AS name, receipt.class_group AS "group",
               ${decisions ? "CASE WHEN receipt.approved_at IS NULL THEN 'pending' ELSE 'approved' END" : "'pending'"} AS decision,
              ${decisions ? reviewRevision : 'NULL'} AS "reviewRevision",
              ${decisions ? stages : 'NULL'} AS "currentStages",
             receipt.result, receipt.received_at AS "receivedAt", receipt.schedule_revision AS "scheduleRevision",
             (contest.updated_at IS DISTINCT FROM receipt.contest_revision) AS "contestRevised",
             (contest._status IS DISTINCT FROM 'published' OR
                ${stages}
                IS DISTINCT FROM
               (SELECT jsonb_agg(step.value - 'reason' - 'status' ORDER BY step.ordinality)
                FROM jsonb_array_elements(receipt.result->'dates') WITH ORDINALITY AS step)) AS "stagesChanged"
      FROM katalis_private.registration_receipt AS receipt JOIN assigned AS contest ON contest.id = receipt.contest_id
      ${decisions ? `WHERE receipt.approved_at IS ${queue === 'approved' ? 'NOT NULL' : 'NULL'}` : ''}
      ORDER BY receipt.received_at ASC, receipt.id ASC LIMIT $2 OFFSET $3
    ) SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page."receivedAt" ASC, page.id ASC), '[]') AS receipts
      FROM page HAVING EXISTS (SELECT FROM assigned)`, [user.id, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  if (!view) return null;
  return { rows: view.receipts.slice(0, PAGE_SIZE), nextPage: view.receipts.length > PAGE_SIZE };
}
