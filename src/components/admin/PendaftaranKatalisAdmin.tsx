import { DefaultTemplate } from '@payloadcms/next/templates';
import { notFound } from 'next/navigation';
import type { AdminViewServerProps, TypedUser } from 'payload';

import { registrationConfig, registrationDecisionsEnabled } from '@/lib/katalis-registration-access';
import { registrationReview, registrationReviewer } from '@/lib/katalis-registration-review';
import { studentPool } from '@/lib/katalis-student-store';

const path = '/admin/pendaftaran-katalis';
const outcomes = {
  clear: 'Tidak bentrok menurut jadwal',
  conflict: 'Bentrok menurut jadwal',
  unknown: 'Belum bisa dipastikan',
};
const wita = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short' });

export async function TautanPendaftaranKatalis({ user }: { user?: TypedUser | null }) {
  const settings = registrationConfig();
  if (!settings || !user) return null;
  // Keep unrelated admin screens usable if the student DB is unavailable.
  const assigned = await registrationReviewer(studentPool(settings), user).catch(() => false);
  if (!assigned) return null;
  const pending = await studentPool(settings).query<{ n: number }>(`SELECT count(*)::int AS n FROM katalis_private.registration_receipt r
    JOIN public.katalis_lomba c ON c.id=r.contest_id WHERE c.application_reviewer_id=$1 AND r.approved_at IS NULL`, [user.id])
    .then(result => result.rows[0].n).catch(() => 0);
  return <a className="nav__link" href={path}><span className="nav__link-label">Pengajuan KATALIS{pending > 0 && <strong> · {pending} menunggu</strong>}</span></a>;
}

export default async function PendaftaranKatalisAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const settings = registrationConfig();
  if (!settings || !req.user || !user) notFound();
  const requestedPage = searchParams?.halaman;
  const page = typeof requestedPage === 'string' && /^[1-9]\d{0,5}$/.test(requestedPage) ? Number(requestedPage) : 1;
  const decisions = registrationDecisionsEnabled();
  const review = await registrationReview(studentPool(settings), req.user, page, decisions);
  if (!review) notFound();

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
      <div className="persama-admin-storage persama-admin-registration">
        <header className="persama-admin-storage-head">
          <div>
            <h1>Pengajuan KATALIS</h1>
            <p>Hasil di bawah ini disimpan saat siswa mengajukan. Pengajuan dan hasil cek jadwal bukan izin resmi sekolah.</p>
          </div>
        </header>
        {decisions && searchParams?.keputusan === 'tersimpan' && (
          <p id="hasil-keputusan" tabIndex={-1} role="status">Keputusan tersimpan. Hubungi siswa secara pribadi untuk tindak lanjut.</p>
        )}
        {decisions && searchParams?.keputusan === 'berubah' && (
          <p id="hasil-keputusan" tabIndex={-1} role="alert">Informasi lomba berubah. Persetujuan belum dicatat. Periksa informasi terbaru sebelum mencoba lagi.</p>
        )}
        {review.rows.length === 0 ? <p>{page === 1 ? 'Belum ada pengajuan untuk lomba yang Anda tinjau.' : 'Tidak ada pengajuan di halaman ini.'}</p> : (
          <section>
            <h2 className="persama-admin-storage-judul">Pengajuan terbaru</h2>
            <div className="persama-admin-storage-kartu">
              {review.rows.map(receipt => (
                <article key={receipt.id}>
                  <h3>{receipt.name}</h3>
                  <p>{receipt.contest} · {receipt.group}</p>
                  <small>Diterima <time dateTime={receipt.receivedAt}>{wita.format(new Date(receipt.receivedAt))} WITA</time></small>
                  <small>Revisi jadwal sekolah: {receipt.scheduleRevision ?? 'Tidak tersedia'}</small>
                  {receipt.stagesChanged ? (
                    <p className="persama-admin-storage-notice">Tahap terbit telah berubah atau lomba tidak lagi terbit. Periksa jadwal terbaru sebelum menindaklanjuti.</p>
                  ) : receipt.contestRevised ? (
                    <p className="persama-admin-storage-notice">Informasi lomba diperbarui setelah pengajuan. Tahap wajib hadir masih sama.</p>
                  ) : null}
                  <p>Hasil keseluruhan: <b>{outcomes[receipt.result.status]}</b></p>
                  <details>
                    <summary>Hasil per tahap wajib hadir</summary>
                    <ol>
                      {receipt.result.dates.map((stage, index) => (
                        <li key={index}>{stage.name} ({stage.date ?? 'Tanggal belum diumumkan'}): {outcomes[stage.status]} — {stage.reason}</li>
                      ))}
                    </ol>
                  </details>
                  {receipt.stagesChanged && receipt.currentStages && (
                    <details>
                      <summary>Tahap lomba terbaru</summary>
                      {receipt.currentStages.length ? <ol>{receipt.currentStages.map((stage, index) => (
                        <li key={index}>{stage.name} ({stage.date ?? 'Tanggal belum diumumkan'})</li>
                      ))}</ol> : <p>Belum ada tahap yang bisa diperiksa.</p>}
                    </details>
                  )}
                  {decisions && <>
                    <p><strong>{receipt.decision === 'approved' ? 'Disetujui sekolah' : 'Menunggu keputusan sekolah'}</strong></p>
                    {receipt.decision === 'pending' && receipt.reviewRevision && (
                      <form action="/api/katalis/v1/keputusan" method="post" aria-label={`Catat persetujuan untuk ${receipt.name}, ${receipt.contest}`}>
                        <input type="hidden" name="bukti" value={receipt.id} />
                        <input type="hidden" name="revisi" value={receipt.reviewRevision} />
                        <input id={`konfirmasi-${receipt.id}`} type="checkbox" name="konfirmasi" value="ya" required />{' '}
                        <label htmlFor={`konfirmasi-${receipt.id}`}>Saya sudah mengonfirmasi pengajuan siswa, memeriksa tahap dan jadwal sekolah terbaru, dan mendapat izin sekolah.</label>
                        <button type="submit" className="persama-admin-storage-link">Catat persetujuan sekolah</button>
                      </form>
                    )}
                  </>}
                </article>
              ))}
            </div>
          </section>
        )}
        {(page > 1 || review.nextPage) && (
          <nav className="persama-admin-registration-pages" aria-label="Halaman pengajuan KATALIS">
            {page > 1 && <a className="persama-admin-storage-link" href={`${path}?halaman=${page - 1}`} rel="prev">Sebelumnya</a>}
            <span>Halaman {page}</span>
            {review.nextPage && <a className="persama-admin-storage-link" href={`${path}?halaman=${page + 1}`} rel="next">Berikutnya</a>}
          </nav>
        )}
      </div>
    </DefaultTemplate>
  );
}
