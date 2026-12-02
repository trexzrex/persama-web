import { DefaultTemplate } from '@payloadcms/next/templates';
import { notFound } from 'next/navigation';
import type { AdminViewServerProps } from 'payload';

import { readApplicationReview } from '@/lib/katalis-application-review';

const groupLabels = { 'uji-a': 'Kelompok Uji A', 'uji-b': 'Kelompok Uji B', 'uji-c': 'Kelompok Uji C' };
const outcomeLabels = {
  clear: 'Tidak bentrok menurut jadwal',
  conflict: 'Bentrok menurut jadwal',
  unknown: 'Belum bisa dipastikan',
};
const reasonLabels = {
  lab: 'Blok lab uji',
  uncovered: 'Belum ada cakupan jadwal uji',
  'missing-date': 'Tanggal belum diumumkan',
  'no-conflict': 'Tidak ada bentrok dalam jadwal uji',
};
const wita = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short' });

export default async function PengajuanUjiAdmin({ initPageResult, params, searchParams }: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const receipts = await readApplicationReview(req.user);
  if (!receipts || !req.user) notFound();

  return (
    <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload}
      permissions={permissions} req={req} searchParams={searchParams} user={req.user} visibleEntities={visibleEntities}>
      <div className="persama-admin-storage">
        <header className="persama-admin-storage-head">
          <div>
            <h1>Pengajuan Uji KATALIS</h1>
            <p>Data fiktif · Hanya baca.</p>
          </div>
        </header>
        {receipts.length === 0 ? <p>Belum ada pengajuan uji.</p> : (
          <section aria-labelledby="pengajuan-uji-terbaru">
            <h2 className="persama-admin-storage-judul" id="pengajuan-uji-terbaru">Pengajuan uji terbaru</h2>
            <p className="persama-admin-storage-catatan">Maksimal 100 pengajuan.</p>
            <div className="persama-admin-storage-kartu">
              {receipts.map(receipt => (
                <article key={receipt.student_id}>
                  <h3>{groupLabels[receipt.class_group]}</h3>
                  <small>Diterima <time dateTime={receipt.saved_at}>{wita.format(new Date(receipt.saved_at))} WITA</time></small>
                  <small>Revisi jadwal: {receipt.schedule_revision}</small>
                  <p>Hasil keseluruhan: <b>{outcomeLabels[receipt.outcome]}</b></p>
                  {receipt.outcome === 'clear' ? <p>Bukan izin resmi sekolah.</p> : null}
                  <h4>Hasil per tahap wajib hadir</h4>
                  <ul>
                    {receipt.stages.map(stage => (
                      <li key={stage.name}>{stage.name} ({stage.date ?? 'Tanggal belum diumumkan'}): {outcomeLabels[stage.outcome]} — {reasonLabels[stage.reason]}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </DefaultTemplate>
  );
}
