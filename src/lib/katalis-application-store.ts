import { APPLICATION_SCHEDULE_REVISION, evaluateFixtureSchedule, hasCanonicalStages, isApplicationGroup, type ApplicationGroup, type ScheduleResult } from './katalis-application-fixture';
import { APPLICATION_SLUG } from './katalis-local';
import { studentDigest, type StudentConfig } from './katalis-student-access';
import { SESSION_PURPOSE, studentPool } from './katalis-student-store';

type Saved = { group: ApplicationGroup } & ScheduleResult;
type Contest = {
  open: boolean;
  deadline: string;
  revision: Date;
  stages: { name: string; date: string | null }[];
};

export async function applicationOperation(settings: StudentConfig, action: 'status' | 'submit', session: string, group: unknown) {
  const client = await studentPool(settings).connect();
  try {
    await client.query('BEGIN');
    const result = await performOperation();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  async function performOperation() {
    // Keep the session and account valid until this operation commits. Logout
    // or account disable either happens before this lookup or waits for it.
    const account = await client.query<{ id: string }>(
      `SELECT student.id FROM katalis_private.session AS session
       JOIN katalis_private.student AS student ON student.id = session.student_id
       WHERE session.digest = $1 AND session.expires_at > clock_timestamp() AND student.enabled
       FOR SHARE OF session, student`,
      [studentDigest(settings.key, SESSION_PURPOSE, session)],
    );
    const studentId = account.rows[0]?.id;
    if (!studentId) return { status: 'invalid' } as const;

    const readReceipt = async () => (await client.query<Saved>(
      `SELECT class_group AS "group", outcome, stages FROM katalis_private.application_receipt
       WHERE student_id = $1 AND contest_slug = $2`, [studentId, APPLICATION_SLUG],
    )).rows[0];
    const receipt = await readReceipt();
    if (receipt) return { status: 'saved', ...receipt } as const;

    // Read Payload's published row and ordered attendance stages in the same
    // transaction as the save. The organizer deadline is not consulted.
    const contest = (await client.query<Contest>(
      `SELECT (clock_timestamp() AT TIME ZONE 'Asia/Makassar')::date <= fixture.internal_deadline AS open,
              to_char(fixture.internal_deadline, 'YYYY-MM-DD') AS deadline,
              contest.updated_at AS revision,
              ARRAY(SELECT json_build_object('name', stage.name, 'date', NULLIF(stage.date, ''))
                    FROM public.katalis_lomba_attendance_stages AS stage
                    WHERE stage._parent_id = contest.id ORDER BY stage._order) AS stages
       FROM public.katalis_lomba AS contest
       JOIN katalis_private.application_fixture AS fixture ON fixture.contest_slug = contest.slug
       WHERE contest.slug = $1 AND contest._status = 'published' AND contest.registration_mode = 'sekolah'
       FOR SHARE OF contest, fixture`, [APPLICATION_SLUG],
    )).rows[0];
    if (!contest?.open || !hasCanonicalStages(contest.stages)) {
      const concurrent = await readReceipt();
      return concurrent ? { status: 'saved', ...concurrent } as const : { status: 'closed' } as const;
    }
    if (action === 'status') return { status: 'open', deadline: contest.deadline } as const;
    if (!isApplicationGroup(group)) return { status: 'group' } as const;

    const schedule = evaluateFixtureSchedule(group, contest.stages);
    const inserted = await client.query<Saved>(
      `INSERT INTO katalis_private.application_receipt
         (student_id, contest_slug, class_group, outcome, stages, contest_revision, schedule_revision)
       SELECT $1, $2, $3, $4, $5::jsonb, $6, $7
       FROM katalis_private.application_fixture
       WHERE contest_slug = $2 AND (clock_timestamp() AT TIME ZONE 'Asia/Makassar')::date <= internal_deadline
       ON CONFLICT (student_id, contest_slug) DO NOTHING
       RETURNING class_group AS "group", outcome, stages`,
      [studentId, APPLICATION_SLUG, group, schedule.outcome, JSON.stringify(schedule.stages), contest.revision, APPLICATION_SCHEDULE_REVISION],
    );
    // READ COMMITTED gives this separate statement visibility of a winner that
    // committed while the unique-index insert was waiting.
    const saved = inserted.rows[0] ?? await readReceipt();
    return saved ? { status: 'saved', ...saved } as const : { status: 'closed' } as const;
  }
}
