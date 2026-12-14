import { DefaultTemplate } from '@payloadcms/next/templates';
import { notFound } from 'next/navigation';
import type { AdminViewServerProps, TypedUser } from 'payload';

import { studentConfig } from '@/lib/katalis-student-access';
import { studentPool } from '@/lib/katalis-student-store';

const path = '/admin/aspirasi-katalis';
const pageSize = 20;
const wita = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short' });

export async function TautanAspirasiKatalis({ user }: { user?: TypedUser | null }) {
  const settings = studentConfig();
  if (!settings || !user) return null;
  const count = await studentPool(settings).query<{ n: number }>("SELECT count(*)::int AS n FROM katalis_private.aspiration WHERE status='baru'")
    .then(result => result.rows[0].n).catch(() => 0);
  return <a className="nav__link" href={path}><span className="nav__link-label">Aspirasi siswa{count > 0 && <strong> · {count} baru</strong>}</span></a>;
}

const labels = { baru: 'Baru', dibaca: 'Dibaca', ditindak: 'Ditindaklanjuti' };
type Row = { id: string; status: keyof typeof labels; identity: 'anonymous' | 'named'; name: string | null; message: string; receivedAt: Date };

export default async function AspirasiKatalisAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const settings = studentConfig();
  if (!settings || !req.user || !user) notFound();
  const requested = searchParams?.halaman;
  const page = typeof requested === 'string' && /^[1-9]\d{0,5}$/.test(requested) ? Number(requested) : 1;
  let rows: Row[] = [];
  const filter = typeof searchParams?.status === 'string' && Object.hasOwn(labels, searchParams.status) ? searchParams.status : '';
  const result = searchParams?.hasil;
  let failed = false;
  try {
    rows = (await studentPool(settings).query<Row>(
      `SELECT id, status, identity, CASE WHEN identity='named' THEN official_name END AS name, message, received_at AS "receivedAt"
       FROM katalis_private.aspiration WHERE ($3::text='' OR status=$3) ORDER BY received_at DESC, id DESC LIMIT $1 OFFSET $2`,
      [pageSize + 1, (page - 1) * pageSize, filter])).rows;
  } catch {
    failed = true;
  }
  const nextPage = rows.length > pageSize;
  const visible = rows.slice(0, pageSize);

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
      <div className="persama-admin-storage persama-admin-registration">
        <header className="persama-admin-storage-head">
          <div>
            <h1>Aspirasi siswa</h1>
            <p>Pesan tanpa nama tidak menampilkan identitas pengirim di panel ini.</p>
          </div>
        </header>
        <nav className="persama-admin-registration-pages" aria-label="Filter aspirasi" style={{ flexWrap: 'wrap' }}>
          {Object.entries({ '': 'Semua', ...labels }).map(([key, label]) =>
            <a key={key} className="persama-admin-storage-link" href={key ? `${path}?status=${key}` : path}
              aria-current={filter === key ? 'page' : undefined} style={filter === key ? { fontWeight: 700, textDecoration: 'underline' } : undefined}>{label}</a>)}
        </nav>
        {result === 'galat' || result === 'berubah' ? <p role="alert">{result === 'galat' ? 'Perubahan gagal disimpan. Coba lagi.' : 'Pesan sudah berubah. Periksa status terbaru.'}</p>
          : result === 'hapus' ? <p role="status">Pesan dihapus.</p> : typeof result === 'string' && Object.hasOwn(labels, result) && <p role="status">Status tersimpan.</p>}
        {failed ? <p role="alert">Pesan belum dapat dimuat. Muat ulang halaman.</p> : visible.length === 0 ? <p>{page === 1 ? filter ? 'Tidak ada pesan dengan status ini.' : 'Belum ada aspirasi.' : 'Tidak ada aspirasi di halaman ini.'}</p> : (
          <section>
            <h2 className="persama-admin-storage-judul">Aspirasi terbaru</h2>
            <div className="persama-admin-storage-kartu">
              {visible.map(row => (
                <article key={row.id} style={{ overflowWrap: 'anywhere' }}>
                  <strong>{labels[row.status]}</strong>
                  <h3>{row.identity === 'named' ? row.name ?? 'Dengan nama' : 'Tanpa nama'}</h3>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{row.message}</p>
                  <small>Diterima <time dateTime={row.receivedAt.toISOString()}>{wita.format(row.receivedAt)} WITA</time></small>
                  {['status', 'hapus'].map(mode => <form key={mode} method="post" action="/api/admin/aspirasi" style={{ marginTop: '1rem' }}>
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="sebelum" value={row.status} />
                    <input type="hidden" name="filter" value={filter} />
                    <input type="hidden" name="halaman" value={page} />
                    {mode === 'status' ? <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                      {Object.entries(labels).filter(([key]) => key !== row.status).map(([key, label]) =>
                        <button key={key} className="persama-admin-storage-link" name="aksi" value={key}>Tandai {label.toLowerCase()}</button>)}
                    </div> : <details><summary style={{ cursor: 'pointer' }}>Hapus pesan</summary>
                      <label><input type="checkbox" name="konfirmasi" value="ya" required /> Saya mengerti pesan akan dihapus permanen.</label>{' '}
                      <button name="aksi" value="hapus">Hapus permanen</button>
                    </details>}
                  </form>)}
                </article>
              ))}
            </div>
          </section>
        )}
        {(page > 1 || nextPage) && (
          <nav className="persama-admin-registration-pages" aria-label="Halaman aspirasi siswa">
            {page > 1 && <a className="persama-admin-storage-link" href={`${path}?status=${filter}&halaman=${page - 1}`} rel="prev">Sebelumnya</a>}
            <span>Halaman {page}</span>
            {nextPage && <a className="persama-admin-storage-link" href={`${path}?status=${filter}&halaman=${page + 1}`} rel="next">Berikutnya</a>}
          </nav>
        )}
      </div>
    </DefaultTemplate>
  );
}
