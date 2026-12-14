export type DirectoryStudent = { id: string; nis: string | null; name: string | null; enabled: boolean; canReset: boolean; maskedPhone: string | null };

export function directoryPage(students: readonly DirectoryStudent[], search: string, requestedPage: number) {
  const query = search.trim().toLocaleLowerCase('id');
  const matches = students.filter(student => !query || student.nis?.includes(query) ||
    student.name?.toLocaleLowerCase('id').includes(query));
  matches.sort((first, second) => {
    if (first.nis === null || second.nis === null) {
      if (first.nis !== second.nis) return first.nis === null ? 1 : -1;
    } else {
      const a = BigInt(first.nis);
      const b = BigInt(second.nis);
      if (a !== b) return a < b ? -1 : 1;
      if (first.nis !== second.nis) return first.nis.localeCompare(second.nis);
    }
    return first.id.localeCompare(second.id);
  });
  const size = 25;
  const pages = Math.max(1, Math.ceil(matches.length / size));
  const page = Math.max(1, Math.min(requestedPage, pages));
  const start = (page - 1) * size;
  return { students: matches.slice(start, start + size), total: matches.length, page, pages, start };
}
