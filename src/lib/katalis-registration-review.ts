import type { DatabaseAdapter } from 'payload';

import { registrationReviewerId, type RegistrationResult } from './katalis-registration-policy';

type Pool = DatabaseAdapter['pool'];
type User = { id: string | number; collection?: string } | null | undefined;
const PAGE_SIZE = 20;
const assigned = 'contest.application_reviewer_id = $1 AND EXISTS (SELECT 1 FROM public.users WHERE id = $1)';

export async function registrationReviewer(pool: Pool, user: User) {
  if (user?.collection !== 'users' || !registrationReviewerId(user.id)) return false;
  const { rowCount } = await pool.query(`SELECT 1 FROM public.katalis_lomba AS contest WHERE ${assigned} LIMIT 1`, [user.id]);
  return Boolean(rowCount);
}

type ReviewRow = {
  id: string; contest: string; name: string; group: string; result: RegistrationResult;
  receivedAt: string; scheduleRevision: string | null; stagesChanged: boolean; contestRevised: boolean;
};

export async function registrationReview(pool: Pool, user: User, page: number) {
  if (user?.collection !== 'users' || !registrationReviewerId(user.id)) return null;
  // Check assignment in the same statement that reads PII, so reassignment
  // cannot mix permission from one snapshot with data from another snapshot.
  const { rows: [view] } = await pool.query<{ receipts: ReviewRow[] }>(`
    WITH assigned AS MATERIALIZED (SELECT id, title, _status, updated_at FROM public.katalis_lomba AS contest WHERE ${assigned}),
    page AS (
      SELECT receipt.id, contest.title AS contest, receipt.full_name AS name, receipt.class_group AS "group",
             receipt.result, receipt.received_at AS "receivedAt", receipt.schedule_revision AS "scheduleRevision",
             (contest.updated_at IS DISTINCT FROM receipt.contest_revision) AS "contestRevised",
             (contest._status IS DISTINCT FROM 'published' OR
               (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', name, 'date', NULLIF(date, '')) ORDER BY _order, id), '[]')
                FROM public.katalis_lomba_attendance_stages WHERE _parent_id = contest.id)
                IS DISTINCT FROM
               (SELECT jsonb_agg(step.value - 'reason' - 'status' ORDER BY step.ordinality)
                FROM jsonb_array_elements(receipt.result->'dates') WITH ORDINALITY AS step)) AS "stagesChanged"
      FROM katalis_private.registration_receipt AS receipt JOIN assigned AS contest ON contest.id = receipt.contest_id
      ORDER BY receipt.received_at DESC, receipt.id DESC LIMIT $2 OFFSET $3
    ) SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page."receivedAt" DESC, page.id DESC), '[]') AS receipts
      FROM page HAVING EXISTS (SELECT FROM assigned)`, [user.id, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  if (!view) return null;
  return { rows: view.receipts.slice(0, PAGE_SIZE), nextPage: view.receipts.length > PAGE_SIZE };
}
