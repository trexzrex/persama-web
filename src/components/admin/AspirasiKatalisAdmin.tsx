import { DefaultTemplate } from '@payloadcms/next/templates';
import { notFound } from 'next/navigation';
import type { AdminViewServerProps, TypedUser } from 'payload';

import { studentConfig } from '@/lib/katalis-student-access';
import { studentPool } from '@/lib/katalis-student-store';

const path = '/admin/aspirasi-katalis';
const pageSize = 20;
const wita = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short' });

export function TautanAspirasiKatalis({ user }: { user?: TypedUser | null }) {
  if (!studentConfig() || !user) return null;
  return <a className="nav__link" href={path}><span className="nav__link-label">Aspirasi siswa</span></a>;
}

type Row = { identity: 'anonymous' | 'named'; name: string | null; message: string; receivedAt: Date };

export default async function AspirasiKatalisAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const settings = studentConfig();
  if (!settings || !req.user || !user) notFound();
  const requested = searchParams?.halaman;
  const page = typeof requested === 'string' && /^[1-9]\d{0,5}$/.test(requested) ? Number(requested) : 1;
  let rows: Row[] = [];
  try {
    rows = (await studentPool(settings).query<Row>(
      `SELECT identity, official_name AS name, message, received_at AS "receivedAt"
       FROM katalis_private.aspiration ORDER BY received_at DESC, id DESC LIMIT $1 OFFSET $2`,
      [pageSize + 1, (page - 1) * pageSize])).rows;
  } catch {
    rows = [];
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
            <p>Pesan dikirim siswa yang sudah masuk. Pesan tanpa nama tidak menyimpan identitas siswa.</p>
          </div>
        </header>
        {visible.length === 0 ? <p>{page === 1 ? 'Belum ada aspirasi.' : 'Tidak ada aspirasi di halaman ini.'}</p> : (
          <section>
            <h2 className="persama-admin-storage-judul">Aspirasi terbaru</h2>
            <div className="persama-admin-storage-kartu">
              {visible.map((row, index) => (
                <article key={index}>
                  <h3>{row.identity === 'named' ? row.name ?? 'Dengan nama' : 'Tanpa nama'}</h3>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{row.message}</p>
                  <small>Diterima <time dateTime={row.receivedAt.toISOString()}>{wita.format(row.receivedAt)} WITA</time></small>
                </article>
              ))}
            </div>
          </section>
        )}
        {(page > 1 || nextPage) && (
          <nav className="persama-admin-registration-pages" aria-label="Halaman aspirasi siswa">
            {page > 1 && <a className="persama-admin-storage-link" href={`${path}?halaman=${page - 1}`} rel="prev">Sebelumnya</a>}
            <span>Halaman {page}</span>
            {nextPage && <a className="persama-admin-storage-link" href={`${path}?halaman=${page + 1}`} rel="next">Berikutnya</a>}
          </nav>
        )}
      </div>
    </DefaultTemplate>
  );
}
