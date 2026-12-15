"use client";

import { useId, useState, type FormEvent, type ReactNode } from 'react';

export default function AdminActionForm({ action, label, children }: {
  action: '/api/admin/impor-siswa' | '/api/admin/kata-sandi' | '/api/admin/aspirasi' | '/api/katalis/v1/keputusan';
  label?: string;
  children: ReactNode;
}) {
  const upload = action === '/api/admin/impor-siswa';
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const errorId = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const invalid = form.querySelector<HTMLInputElement>('input:invalid');
    if (invalid) {
      setError(invalid.type === 'file' ? 'Pilih berkas daftar siswa terlebih dahulu.' : 'Centang konfirmasi untuk melanjutkan.');
      invalid.setAttribute('aria-invalid', 'true');
      if (!invalid.getAttribute('aria-describedby')?.split(' ').includes(errorId)) {
        invalid.setAttribute('aria-describedby', [invalid.getAttribute('aria-describedby'), errorId].filter(Boolean).join(' '));
      }
      invalid.focus();
      return;
    }
    setPending(true);
    setError('');
    try {
      const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
      const fields = new URLSearchParams();
      if (!upload) data.forEach((value, name) => fields.append(name, String(value)));
      const response = await fetch(form.action, { method: 'POST', body: upload ? data : fields });
      if (response.redirected && new URL(response.url).origin === location.origin) {
        location.assign(response.url + (action === '/api/katalis/v1/keputusan' ? '#hasil-keputusan' : ''));
        return;
      }
      setError(response.status === 413 ? 'Ukuran berkas melebihi batas server.' : 'Permintaan gagal. Periksa data dan coba lagi.');
    } catch {
      setError('Koneksi terputus. Periksa hasilnya sebelum mengirim ulang.');
    }
    setPending(false);
  }
  return <form method="post" noValidate action={action} aria-label={label} aria-busy={pending}
    encType={upload ? 'multipart/form-data' : undefined} className={upload ? 'persama-impor-form' : undefined}
    aria-labelledby={upload ? 'judul-impor' : undefined} onSubmit={submit} onChange={event => {
      for (const field of event.currentTarget.querySelectorAll('input[aria-invalid="true"]')) {
        field.setAttribute('aria-invalid', 'false');
        const ids = field.getAttribute('aria-describedby')?.split(' ').filter(id => id !== errorId);
        if (ids?.length) field.setAttribute('aria-describedby', ids.join(' '));
        else field.removeAttribute('aria-describedby');
      }
      setError('');
    }}>
    {children}
    {error && <p id={errorId} role="alert" className="persama-impor-galau">{error}</p>}
    {pending && <span role="status">Memproses…</span>}
    {(upload || action === '/api/admin/kata-sandi') && <div className="persama-impor-aksi"><button type="submit" disabled={pending} className="persama-impor-kirim">
      {pending ? 'Memproses…' : upload ? 'Unggah' : 'Kembalikan sandi ke NIS'}
    </button></div>}
  </form>;
}
