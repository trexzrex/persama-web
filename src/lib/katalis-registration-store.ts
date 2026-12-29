import type { DatabaseAdapter } from 'payload';

import { matchingRegistrationStages, openRegistrationDeadline, registrationStageList, validOfficialName,
  type RegistrationEnvelope, type RegistrationListItem, type RegistrationReply, type RegistrationResult } from './katalis-registration-policy';
import { studentDigest } from './katalis-student-access';
import { SESSION_PURPOSE } from './katalis-student-store';

type Receipt = { group: string; receivedAt: Date; result: RegistrationResult; scheduleRevision: string | null; approvedAt: Date | null };
const receiptFields = 'class_group AS "group", received_at AS "receivedAt", result, schedule_revision AS "scheduleRevision"';

function received(receipt: Receipt, decisions: boolean): RegistrationReply {
  const { approvedAt, receivedAt, ...snapshot } = receipt;
  return { status: 'received', receipt: { ...snapshot, receivedAt: receivedAt.toISOString() },
    ...(decisions && { decision: approvedAt ? 'approved' : 'pending' }) };
}

export async function registrationOperation(pool: DatabaseAdapter['pool'], key: string, envelope: RegistrationEnvelope, intake: boolean, decisions: boolean): Promise<RegistrationReply> {
  if ((!intake && !decisions) || (envelope.action === 'list' && !decisions) || (envelope.action === 'submit' && !intake)) {
    return { status: 'closed' };
  }
  const receiptProjection = `${receiptFields}, ${decisions ? 'approved_at' : 'NULL'} AS "approvedAt"`;
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const result = await performOperation();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  async function performOperation(): Promise<RegistrationReply> {
    const digest = studentDigest(key, SESSION_PURPOSE, envelope.session);
    const account = (await client.query<{ id: string; expires: Date }>(`
      SELECT student.id, session.expires_at AS expires FROM katalis_private.session AS session
      JOIN katalis_private.student AS student ON student.id = session.student_id
      WHERE session.digest = $1 AND session.expires_at > clock_timestamp() AND student.enabled
      FOR SHARE OF session, student`, [digest])).rows[0];
    if (!account) return { status: 'invalid' };
    if (envelope.action === 'list') {
      const { rows } = await client.query<RegistrationListItem>(`
        SELECT contest.slug, CASE WHEN contest._status = 'published' THEN contest.title ELSE 'Lomba tidak lagi terbit' END AS title,
               receipt.received_at AS "receivedAt", CASE WHEN receipt.approved_at IS NULL THEN 'pending' ELSE 'approved' END AS decision
        FROM katalis_private.registration_receipt AS receipt JOIN public.katalis_lomba AS contest ON contest.id = receipt.contest_id
        WHERE receipt.student_id = $1 AND clock_timestamp() < $2::timestamptz
        ORDER BY receipt.received_at DESC, receipt.id DESC`, [account.id, account.expires]);
      return { status: 'listed', entries: rows };
    }

    // Publication and stage writes lock the parent. Acquire that lock FIRST.
    // A combined locking SELECT with a stage
    // subquery could use an old child snapshot after waiting for a publisher.
    const contest = (await client.query<{
      id: number; slug: string; sourceUrl: string | null; _status: string; registrationMode: string;
      title: string; category: string; summary: string; description: string; organizer: string; requirements: string;
      registrationDeadline: string | null; applicationDeadline: string | null; applicationReviewer: number | null; revision: Date;
    }>(`SELECT id, slug, source_url AS "sourceUrl", _status, registration_mode AS "registrationMode",
              title, category, summary, description, organizer, requirements,
              registration_deadline AS "registrationDeadline", application_deadline AS "applicationDeadline",
              application_reviewer_id AS "applicationReviewer", updated_at AS revision
       FROM public.katalis_lomba AS contest WHERE slug = $1 FOR SHARE OF contest`, [envelope.slug])).rows[0];
    if (!contest) return { status: 'closed' };

    const readReceipt = async () => (await client.query<Receipt>(
      `SELECT ${receiptProjection} FROM katalis_private.registration_receipt WHERE student_id = $1 AND contest_id = $2`,
      [account.id, contest.id],
    )).rows[0];
    const { rows: [{ now }] } = await client.query<{ now: Date }>('SELECT clock_timestamp() AS now');
    if (account.expires <= now) return { status: 'invalid' };
    const existing = await readReceipt();
    if (existing) return received(existing, decisions);
    if (!intake) return { status: 'closed' };

    const { stages } = (await client.query<{ stages: unknown }>(`
      SELECT ARRAY(SELECT json_build_object('name', name, 'date', NULLIF(date, ''))
        FROM public.katalis_lomba_attendance_stages WHERE _parent_id = $1 ORDER BY _order, id) AS stages`, [contest.id])).rows[0];
    // The catalog's reviewer FK also keeps the referenced account in existence
    // while the parent is locked (deleting an account must null that field).
    const deadline = openRegistrationDeadline({ ...contest, attendanceStages: stages }, now.getTime());
    if (!deadline) return { status: 'closed' };
    const { rows: [identity] } = await client.query<{ officialName: string | null }>(
      'SELECT official_name AS "officialName" FROM katalis_private.student WHERE id = $1 AND clock_timestamp() < $2::timestamptz',
      [account.id, account.expires],
    );
    if (!identity) return { status: 'invalid' };
    const { officialName } = identity;
    if (!validOfficialName(officialName)) return { status: 'name-missing' };
    if (envelope.action === 'status') return { status: 'open', deadline, officialName };
    const { submission } = envelope;
    if (!submission) return { status: 'invalid-fields' };
    if (!registrationStageList(stages) || !matchingRegistrationStages(stages, submission.result)) return { status: 'changed' };

    const inserted = (await client.query<Receipt>(`
      INSERT INTO katalis_private.registration_receipt
        (student_id, contest_id, full_name, class_group, result, schedule_revision, contest_revision, received_at)
      SELECT $1, $2, $3, $4, $5::jsonb, $6, $7, instant.now
      FROM (SELECT clock_timestamp() AS now) AS instant
      WHERE instant.now < $8::timestamptz AND instant.now < $9::timestamptz
      ON CONFLICT (student_id, contest_id) DO NOTHING RETURNING ${receiptProjection}`,
      [account.id, contest.id, officialName, submission.group, JSON.stringify(submission.result),
        submission.scheduleRevision, contest.revision, `${deadline}:00+08:00`, account.expires],
    )).rows[0];
    // A competing insert can win while we wait on the unique constraint. A
    // new READ COMMITTED statement sees that receipt without changing it.
    const saved = inserted ?? await readReceipt();
    return saved ? received(saved, decisions) : { status: 'closed' };
  }
}
