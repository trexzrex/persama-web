export function maskedContact(phone: string | null) {
  return phone ? `•••• ${phone.replace(/\D/g, '').slice(-4)}` : null;
}

type Contact = { name: string | null; phone: string };

export async function contactsWorkbook(rows: Contact[]) {
  const { default: writeExcelFile } = await import('write-excel-file/node');
  const header = ['Nama siswa', 'Nomor telepon'].map(value => ({
    type: String, value, fontWeight: 'bold' as const, textColor: '#FFFFFF', backgroundColor: '#144647', height: 26,
  }));
  const data = rows.map(({ name, phone }, index) => [name ?? '', phone.replace(/[^+0-9]/g, '')].map(value => ({
    type: String, value, backgroundColor: index % 2 ? '#EFF8F5' : '#FFFFFF', textColor: '#143A39', height: 21,
  })));
  return writeExcelFile([header, ...data], {
    sheet: 'Kontak KATALIS', columns: [{ width: 48 }, { width: 26 }], stickyRowsCount: 1,
  }).toBuffer();
}

export function contactsCsv(rows: Contact[]) {
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const lines = rows.map(({ name, phone }) => {
    const label = (name ?? '').replace(/[\r\n\t]/g, ' ').trim();
    const safeName = /^[=+@-]/.test(label) ? `'${label}` : label;
    return `${quote(safeName)},${quote("'" + phone.replace(/[^+0-9]/g, ''))}`;
  });
  return '\uFEFF' + ['Nama,Telepon', ...lines, ''].join('\r\n');
}
