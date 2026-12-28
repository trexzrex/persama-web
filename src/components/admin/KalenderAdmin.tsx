import { DefaultTemplate } from '@payloadcms/next/templates'
import { SetStepNav } from '@payloadcms/ui'
import { notFound, redirect } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'
import { enabled, loadCalendar } from '@/lib/kalender'

export default async function KalenderAdmin({ initPageResult, params, searchParams, user }: AdminViewServerProps) {
  if (!enabled) notFound()
  const { req, permissions, visibleEntities, locale } = initPageResult
  if (!user || req.user?.collection !== 'users') redirect('/admin/login?redirect=%2Fadmin%2Fkalender')
  const { draft, revision, version } = await loadCalendar()
  const action = '/api/admin/kalender'
  const stamp = <input type="hidden" name="revision" value={revision} />
  const edit = (index: number) => {
    const e = draft.agenda[index]
    return <form method="post" action={action} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, paddingBlock: 12 }}>
      {stamp}<input type="hidden" name="index" value={index} />
      <label>Kegiatan <input required name="label" maxLength={160} defaultValue={e?.label} /></label>
      <label>Mulai <input required type="date" min="2026-06-01" max="2027-07-05" name="start" defaultValue={e?.start} /></label>
      <label>Selesai (opsional) <input type="date" min="2026-06-01" max="2027-07-05" name="end" defaultValue={e?.end} /></label>
      <label><input type="checkbox" name="exam" defaultChecked={e?.exams} /> Ujian</label>
      <fieldset><legend>Tingkat (kosong untuk semua)</legend>
        {['X','XI','XII','XIII'].map(g => <label key={g}><input type="checkbox" name="grade" value={g} defaultChecked={e?.grades?.includes(g)} /> {g} </label>)}
      </fieldset>
      <label>Kelas (mis. ABC) <input name="letters" pattern="[A-Ga-g]{1,7}" size={7} defaultValue={e?.classLetters} /></label>
      <button name="action" value="save">{e ? 'Simpan perubahan' : 'Tambah agenda'}</button>
      {e && <><label><input type="checkbox" name="confirm" /> Konfirmasi hapus</label><button name="action" value="delete" formNoValidate>Hapus</button></>}
    </form>
  }
  return <DefaultTemplate i18n={req.i18n} locale={locale} params={params} payload={req.payload} permissions={permissions} req={req} searchParams={searchParams} user={user} visibleEntities={visibleEntities}>
    <SetStepNav nav={[{ label: 'Kalender Akademik' }]} />
    <div className="persama-admin-storage">
      <h1>Kalender Akademik · 2026/2027</h1>
      <p>Draf {revision} · Versi terbit {version}</p>
      {searchParams?.status === 'error' && <p role="alert">Perubahan gagal. Periksa format, tanggal, agenda ganda dan konfirmasi. Muat ulang bila draf berubah.</p>}
      {searchParams?.status === 'ok' && <p role="status">Perubahan tersimpan.</p>}
      <h2>Impor ke draf</h2>
      <p>PDF Kalender Akademik dan kedua Excel PETA BLOK SISTEM harus sama persis dengan edisi sekolah yang sudah diverifikasi. Unggah satu per satu untuk memulihkan agenda atau blok semester tersebut. Excel agenda baru mengganti seluruh agenda. Maksimal 2 MB.</p>
      <details><summary>Format Excel agenda</summary>Kolom lembar pertama: Mulai, Selesai, Kegiatan, Ujian, Tingkat, Kelas. Contoh: 2027-01-04 | 2027-01-05 | Ujian praktik | Ya | X,XI | AB. Kosongkan tingkat dan kelas untuk semua.</details>
      <form action={action} method="post" encType="multipart/form-data">{stamp}
        <input type="file" aria-label="Berkas kalender" name="file" accept=".pdf,.xlsx" required /> <button name="action" value="import">Impor ke draf</button>
      </form>
      <h2>Tambah kegiatan</h2>{edit(-1)}
      <h2>Pratinjau · {draft.agenda.length} agenda</h2>
      {(['gasal','genap'] as const).map(term => <section key={term}>
        <h3>{term === 'gasal' ? 'Gasal · 1 Juni 2026 – 3 Januari 2027' : 'Genap · 4 Januari – 5 Juli 2027'}</h3>
        <details><summary>Jadwal blok · {draft[term].length} kelompok</summary>
          {draft[term].map(g => <details key={g.id}><summary>{g.id}</summary>{g.periods.map(p => <p key={p.start}>{p.start} – {p.end} · {p.label}</p>)}</details>)}
        </details>
        {draft.agenda.map((e,i) => (term === 'gasal' ? e.start <= '2027-01-03' : e.end >= '2027-01-04') && <details key={i}>
          <summary>{e.start}{e.end !== e.start && ` – ${e.end}`} · {e.label} · {e.grades?.join(', ') || 'Semua tingkat'} {e.classLetters} {e.exams && '· Ujian'}</summary>{edit(i)}
        </details>)}
      </section>)}
      <h2>Publikasi ke siswa</h2>
      <p>Periksa tanggal dan sasaran. Penerbitan memperbarui kalender siswa dan cek bentrok lomba. Kedua peta blok dan agenda wajib ada. Blok Genap kelas XIII belum tersedia.</p>
      <form method="post" action={action}>{stamp}
        <label><input type="checkbox" name="confirm" required /> Konfirmasi tindakan </label>
        <button name="action" value="publish">Terbitkan ke KATALIS</button>{' '}
        <button name="action" value="reset">Kosongkan draf</button>{' '}
        {version && <button name="action" value="restore">Ganti draf dengan versi terbit</button>}
      </form>
    </div>
  </DefaultTemplate>
}
