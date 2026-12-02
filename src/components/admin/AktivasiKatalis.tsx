import { notFound, redirect } from 'next/navigation';
import { DefaultTemplate } from '@payloadcms/next/templates';
import type { AdminViewServerProps } from 'payload';

import { officerCanActivate, studentConfig } from '@/lib/katalis-student-access';
import styles from './aktivasi-katalis.module.css';

const messages: Record<string, string> = {
  disetujui: 'Aktivasi disetujui. Minta siswa memilih Cek persetujuan di browser yang tadi ditunjukkan.',
  periksa: 'Persetujuan belum tersimpan. Periksa referensi, kunci petugas, dan konfirmasi identitas.',
  'tidak-disetujui': 'Aktivasi tidak dapat disetujui. Periksa NIS di daftar sekolah, status akun, dan referensi di perangkat siswa.',
  gagal: 'Persetujuan belum bisa disimpan. Coba lagi.',
};

export default function AktivasiKatalis(props: AdminViewServerProps) {
  const { user, i18n, initPageResult, locale, params, payload, permissions, searchParams } = props;
  const settings = studentConfig();
  if (!settings) notFound();
  if (!user) redirect('/admin/login?redirect=%2Fadmin%2Faktivasi-katalis');
  if (!officerCanActivate(user, settings)) notFound();
  const result = searchParams?.hasil;
  const message = typeof result === 'string' && Object.hasOwn(messages, result) ? messages[result] : null;

  return (
    <DefaultTemplate i18n={i18n} locale={locale} params={params} payload={payload} permissions={permissions}
      searchParams={searchParams} user={user} req={initPageResult.req} visibleEntities={initPageResult.visibleEntities}>
      <main className={styles.shell}>
        <h1>Aktivasi akun KATALIS</h1>
        <p>Periksa identitas siswa dan NIS di daftar sekolah. Baca referensi langsung dari perangkat yang akan diaktifkan.</p>
        {message && <p className={styles.result} id="hasil-aktivasi" tabIndex={-1} role={result === 'disetujui' ? 'status' : 'alert'}>{message}</p>}
        <form className={styles.form} method="post" action="/api/katalis/v1/akun/persetujuan">
          <div className={styles.field}>
            <label htmlFor="katalis-nis">NIS siswa</label>
            <input id="katalis-nis" name="nis" inputMode="numeric" maxLength={20} pattern="[0-9]{1,20}" autoComplete="off" required />
          </div>
          <div className={styles.field}>
            <label htmlFor="katalis-reference">Referensi dari perangkat siswa</label>
            <input id="katalis-reference" name="reference" maxLength={19} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="katalis-reference-help" required />
            <small id="katalis-reference-help">Masukkan empat kelompok karakter seperti yang tampil di perangkat siswa.</small>
          </div>
          <div className={styles.field}>
            <label htmlFor="katalis-officer-key">Kunci petugas KATALIS</label>
            <input id="katalis-officer-key" name="officerKey" type="password" maxLength={64} autoComplete="off" required />
          </div>
          <label className={styles.check}><input type="checkbox" name="verified" value="yes" required /> Saya sudah memeriksa identitas dan perangkat siswa.</label>
          <button type="submit" className={styles.button}>Setujui aktivasi</button>
        </form>
      </main>
    </DefaultTemplate>
  );
}
