"use client";

import { useRef, useState } from "react";

const ACCEPT = ".pdf,.csv,.tsv,.txt";
const LABEL = "Pilih berkas daftar siswa";

export default function BerkasSiswaField() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [fileNameSize, setFileNameSize] = useState("");
  const [dragging, setDragging] = useState(false);

  function catat(file: File | undefined) {
    setFileName(file?.name ?? "");
    setFileNameSize(file ? `${(file.size / 1024).toFixed(0)} KB` : "");
  }

  return (
    <div className="persama-impor-drop" data-dragging={dragging || undefined}>
      <input
        ref={inputRef}
        id="berkas-siswa"
        className="persama-impor-drop-input persama-admin-sr"
        name="berkas"
        type="file"
        accept={ACCEPT}
        required
        onChange={event => catat(event.target.files?.[0])}
        onDragEnter={() => setDragging(true)}
        onDragLeave={() => setDragging(false)}
        onDrop={() => setDragging(false)}
      />
      <div className="persama-impor-drop-isi">
        <span className="persama-impor-drop-ikon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.6"
            strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V4m0 0 4 4m-4-4-4 4" />
            <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
          </svg>
        </span>
        <div className="persama-impor-drop-teks">
          <strong>{fileName || "Letakkan berkas di sini"}</strong>
          {fileName ? (
            <span>{fileNameSize} · siap diunggah</span>
          ) : (
            <span>atau pilih dari perangkat · PDF daftar hadir, CSV, atau TSV</span>
          )}
        </div>
        <button type="button" className="persama-impor-pilih" onClick={() => inputRef.current?.click()}>
          {fileName ? "Ganti berkas" : LABEL}
        </button>
      </div>
    </div>
  );
}
