export const labels = { baru: 'Baru', dibaca: 'Dibaca', ditindak: 'Ditindaklanjuti' };
export type Status = keyof typeof labels;
export const statuses = Object.keys(labels) as Status[];

export function aspirationPage(value: unknown) {
  return typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : 1;
}

export function boardParams(pages: Record<Status, number>) {
  const params = new URLSearchParams();
  for (const key of statuses) if (pages[key] > 1) params.set(key, String(pages[key]));
  return params;
}

export function splitMessage(message: string) {
  let count = 0;
  let end = 0;
  for (const word of message.matchAll(/\S+/g)) {
    if (++count > 40) return [message.slice(0, end), message.slice(end)];
    end = word.index + word[0].length;
  }
  return [message, ''];
}
