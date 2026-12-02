import { applicationEnabled, applicationLiveEnabled, APPLICATION_SLUG } from './katalis-local';
import { studentConfig } from './katalis-student-access';
import { studentPool } from './katalis-student-store';
import type { ApplicationGroup, ScheduleResult } from './katalis-application-fixture';

type ReviewReceipt = {
  student_id: string;
  class_group: ApplicationGroup;
  outcome: ScheduleResult['outcome'];
  stages: ScheduleResult['stages'];
  saved_at: string;
  schedule_revision: string;
};

export async function readApplicationReview(user: { id: number | string; collection?: string } | null | undefined) {
  if (!(applicationEnabled() || applicationLiveEnabled()) || user?.collection !== 'users' || !Number.isSafeInteger(user.id)) return null;
  const settings = studentConfig();
  if (!settings) return null;
  const { rows } = await studentPool(settings).query<{ receipts: ReviewReceipt[] }>(
    `SELECT COALESCE((SELECT jsonb_agg(to_jsonb(receipt) ORDER BY receipt.saved_at DESC)
      FROM (SELECT student_id, class_group, outcome, stages, saved_at, schedule_revision FROM katalis_private.application_receipt
            WHERE contest_slug = $1 ORDER BY saved_at DESC LIMIT 100) AS receipt), '[]'::jsonb) AS receipts
     FROM katalis_private.application_fixture WHERE contest_slug = $1 AND reviewer_id = $2`, [APPLICATION_SLUG, user.id],
  );
  return rows[0]?.receipts ?? null;
}
