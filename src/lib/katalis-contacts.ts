export function maskedContact(phone: string | null) {
  return phone ? `•••• ${phone.replace(/\D/g, '').slice(-4)}` : null;
}

export function contactsCsv(rows: { name: string | null; phone: string }[]) {
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const lines = rows.map(({ name, phone }) => {
    const label = (name ?? '').replace(/[\r\n\t]/g, ' ').trim();
    const safeName = /^[=+@-]/.test(label) ? `'${label}` : label;
    return `${quote(safeName)},${quote("'" + phone.replace(/[^+0-9]/g, ''))}`;
  });
  return '\uFEFF' + ['Nama,Telepon', ...lines, ''].join('\r\n');
}
