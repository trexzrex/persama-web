import { DefaultTemplate } from '@payloadcms/next/templates';
import { notFound } from 'next/navigation';
import type { AdminViewServerProps, TypedUser } from 'payload';

import { studentConfig } from '@/lib/katalis-student-access';
import { studentPool } from '@/lib/katalis-student-store';
import { aspirationPage, boardParams, labels, splitMessage, statuses, type Status } from './aspiration-board';
import styles from './KatalisQueues.module.css';
import AdminActionForm from './AdminActionForm';

const path = '/admin/aspirasi-katalis';
const pageSize = 5;
const wita = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short' });

export async function TautanAspirasiKatalis({ user }: { user?: TypedUser | null }) {
  const settings = studentConfig();
  if (!settings || user?.collection !== 'users') return null;
  const count = await studentPool(settings).query<{ n: number }>("SELECT count(*)::int AS n FROM katalis_private.aspiration WHERE status='baru'")
    .then(result => result.rows[0].n).catch(() => 0);
  return <a className="nav__link" href={path}><span className="nav__link-label">Aspirasi siswa{count > 0 && <strong> · {count} baru</strong>}</span></a>;
}

type Row = { status: Status; total: number; id: string | null; name: string | null; message: string; receivedAt: Date };

function Message({ text }: { text: string }) {
  const [preview, rest] = splitMessage(text);
  return <div className={styles.message}>
    {preview}{rest && <details>
      <summary><span>Baca selengkapnya</span><span>Ringkas pesan</span></summary>
      <span>{rest}</span>
    </details>}
  </div>;
}

export default async function AspirasiKatalisAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const settings = studentConfig();
  if (!settings || req.user?.collection !== 'users' || user?.collection !== 'users') notFound();
  const pages = { baru: aspirationPage(searchParams?.baru), dibaca: aspirationPage(searchParams?.dibaca),
    ditindak: aspirationPage(searchParams?.ditindak) };
  const result = searchParams?.hasil;
  let rows: Row[] | null = null;
  try {
    // Keep counts and pages in one snapshot. An empty column still returns its count.
    rows = (await studentPool(settings).query<Row>(`
      WITH buckets AS MATERIALIZED (
        SELECT s.status, s.page, (SELECT count(*)::int FROM katalis_private.aspiration a WHERE a.status=s.status) AS total
        FROM unnest($1::text[], $2::int[]) AS s(status, page)
      )
      SELECT c.status, c.total, item.* FROM buckets c
      LEFT JOIN LATERAL (
        SELECT id, CASE WHEN identity='named' THEN coalesce(official_name, 'Dengan nama') END AS name,
               message, received_at AS "receivedAt"
        FROM katalis_private.aspiration WHERE status=c.status
        ORDER BY received_at DESC, id DESC LIMIT $3::int
        OFFSET least(c.page - 1, greatest(c.total - 1, 0) / $3::int) * $3::int
      ) item ON true ORDER BY c.status, item."receivedAt" DESC, item.id DESC`,
    [statuses, statuses.map(key => pages[key]), pageSize])).rows;
    for (const row of rows) pages[row.status] = Math.min(pages[row.status], Math.max(1, Math.ceil(row.total / pageSize)));
  } catch {
    rows = null;
  }

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
      <div className={styles.panel}>
        <header>
          <h1>Aspirasi siswa</h1>
          <p>Pesan tanpa nama tidak menampilkan identitas pengirim di panel ini.</p>
        </header>
        {result === 'galat' || result === 'berubah' ? <p role="alert">{result === 'galat' ? 'Perubahan gagal disimpan. Coba lagi.' : 'Pesan sudah berubah. Periksa status terbaru.'}</p>
          : result === 'hapus' ? <p role="status">Pesan dihapus.</p> : typeof result === 'string' && Object.hasOwn(labels, result) && <p role="status">Status tersimpan.</p>}
        {!rows ? <p role="alert">Pesan belum dapat dimuat. Muat ulang halaman.</p> : <div className={styles.board}>
          {statuses.map(status => {
            const items = rows.filter(row => row.status === status);
            const total = items[0]?.total ?? 0;
            const page = pages[status];
            const link = (target: number) => `${path}?${boardParams({ ...pages, [status]: target })}#${status}`;
            return <section className={styles.column} key={status} id={status} aria-labelledby={`judul-${status}`}>
              <h2 id={`judul-${status}`}>{labels[status]} <span>{total}</span></h2>
              {!total && <p>Belum ada pesan.</p>}
              {items.map(row => row.id && <article key={row.id} className={styles.card}>
                <h3>{row.name ?? 'Tanpa nama'}</h3>
                <small>Diterima <time dateTime={row.receivedAt.toISOString()}>{wita.format(row.receivedAt)} WITA</time></small>
                <Message text={row.message} />
                {['status', 'hapus'].map(mode => <AdminActionForm key={mode} action="/api/admin/aspirasi">
                  <input type="hidden" name="id" value={row.id!} />
                  <input type="hidden" name="sebelum" value={status} />
                  {statuses.map(key => <input key={key} type="hidden" name={key} value={pages[key]} />)}
                  {mode === 'status' ? <div className={styles.actions}>
                    {statuses.filter(key => key !== status).map(key =>
                      <button key={key} name="aksi" value={key}>Tandai {labels[key].toLowerCase()}</button>)}
                  </div> : <details className={styles.delete}><summary>Hapus pesan</summary>
                    <label><input type="checkbox" name="konfirmasi" value="ya" required /> Saya mengerti pesan akan dihapus permanen.</label>
                    <button name="aksi" value="hapus">Hapus permanen</button>
                  </details>}
                </AdminActionForm>)}
              </article>)}
              {total > pageSize && <nav className={styles.actions} aria-label={`Halaman aspirasi ${labels[status]}`}>
                {page > 1 && <a href={link(page - 1)}>Sebelumnya</a>}
                <span>{page} / {Math.ceil(total / pageSize)}</span>
                {page * pageSize < total && <a href={link(page + 1)}>Berikutnya</a>}
              </nav>}
            </section>;
          })}
        </div>}
      </div>
    </DefaultTemplate>
  );
}
