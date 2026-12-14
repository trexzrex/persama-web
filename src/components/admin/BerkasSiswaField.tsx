"use client";

import { useState } from "react";

const ACCEPT = ".pdf,.xlsx,.csv,.tsv,.txt";

function ukuran(bytes: number) {
  return bytes >= 1_048_576
    ? `${(bytes / 1_048_576).toFixed(1).replace(".", ",")} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function BerkasSiswaField() {
  const [berkas, setBerkas] = useState<{ nama: string; ukuran: string } | null>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div className="persama-impor-berkas">
      <label className="persama-impor-drop" data-dragging={dragging || undefined}>
        <input
          className="persama-impor-drop-input"
          name="berkas"
          type="file"
          accept={ACCEPT}
          required
          aria-label="Berkas daftar siswa"
          aria-describedby="format-berkas-siswa"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            setBerkas(file ? { nama: file.name, ukuran: ukuran(file.size) } : null);
          }}
          onDragEnter={event => setDragging(event.dataTransfer.types.includes("Files"))}
          onDragLeave={() => setDragging(false)}
          onDrop={() => setDragging(false)}
        />
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"
          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
          <path d="M14 3v5h4" />
        </svg>
        <span aria-hidden="true" className="persama-impor-drop-teks">
          {berkas ? <><strong>{berkas.nama}</strong><span>{berkas.ukuran} · <b>Ganti berkas</b></span></>
            : <span>Tarik berkas ke sini atau <b>pilih berkas</b></span>}
        </span>
      </label>
      <p id="format-berkas-siswa" className="persama-impor-format">
        <span>PDF daftar hadir, Excel (.xlsx), CSV, TSV, atau TXT</span>
        <span>Excel hanya membaca lembar pertama. Gunakan judul kolom NIS dan NAMA di baris pertama. Format NIS sebagai teks agar nol awal tetap ada.</span>
        <span>Maks. 15 MB</span>
      </p>
    </div>
  );
}
