#!/usr/bin/env python3
"""Validate the ABSENSI attendance-table format locally with pypdf's layout mode.

Run with Python 3.10+ and a standalone pypdf installation that supports layout
extraction. Validation writes only aggregate JSON. Exit 1 means the source is
not exportable; exit 2 means an invocation, dependency, or I/O error.

For export, set KATALIS_STUDENT_KEY securely in the environment and choose a
new filename inside an existing private, local, unsynced directory outside Git.
"""

import argparse
from collections import Counter
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import hmac
import io
import json
import logging
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import unicodedata
import warnings


NIS_LENGTH = 6
NIS = re.compile(rf"[0-9]{{{NIS_LENGTH}}}")
NIS_TOKEN = re.compile(rf"\b[0-9]{{{NIS_LENGTH}}}\b")
TITLE = re.compile(r"^ *DAFTAR HADIR KELAS\b", re.IGNORECASE)
TABLE_HEADER = re.compile(r"^ *NOMOR {2,}.*\bNAMA SISWA {2,}JK {2,}KETERANGAN *$", re.IGNORECASE)
NIS_HEADER = re.compile(r"^ *URUT {2,}NIS {2,}(?:[0-9]{1,2} +)*[0-9]{1,2} *$", re.IGNORECASE)
TABLE_END = re.compile(r"^ *JK *= *JENIS KELAMIN\b", re.IGNORECASE)
TABLE_TOTALS = re.compile(
    r"^ *JK *= *JENIS KELAMIN *\( *L *= *([0-9]{1,2}) *[,;/]? *P *[=:] *([0-9]{1,2}) *\)",
    re.IGNORECASE,
)
ORDINAL = re.compile(r"^ {0,3}([1-9][0-9]{0,2})(?= |$)")
DETAILS = re.compile(r"^(\S.*?) {2,}[LP](?: {2,}|$)")
# In this PDF template, wrapped name fragments begin at layout column 26 or 27.
NAME_WRAP = re.compile(r"^ {26,27}(\S+(?: \S+)*)$")
# A page outside the recognized attendance format cannot establish roster
# completeness, so it blocks the strict scope even when only integrity is intact.
# The attendance-only scope is narrower: it may ignore pages that hold no
# attendance table, but it still refuses any malformed or contradictory row.
EXPORT_BLOCKERS = (
    "non_attendance_pages", "unrecognized_pages", "blank_nis_rows", "malformed_nis_rows",
    "malformed_student_rows", "row_number_errors", "unparsed_table_lines",
    "duplicate_nis_rows", "table_total_errors", "extraction_warnings",
)
ATTENDANCE_EXPORT_BLOCKERS = tuple(field for field in EXPORT_BLOCKERS if field != "non_attendance_pages")


def export_readiness(report):
    """Return (strict, attendance_only) export decisions for a scan report."""
    if not report.get("unique_nis"):
        return False, False
    return (
        not any(report[field] for field in EXPORT_BLOCKERS),
        not any(report[field] for field in ATTENDANCE_EXPORT_BLOCKERS),
    )


class RosterError(Exception):
    """Only fixed, non-sensitive diagnostics are safe for display."""


class PrivateArgumentParser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "Invalid arguments. Use --help for usage.\n")


class ExtractionWarnings(logging.Handler):
    def __init__(self):
        super().__init__(logging.WARNING)
        self.count = 0

    def emit(self, record):
        self.count += 1


def extract_pages(pdf_path):
    logger = logging.getLogger("pypdf")
    handler = ExtractionWarnings()
    previous = logger.handlers, logger.level, logger.propagate
    logger.handlers, logger.level, logger.propagate = [handler], logging.WARNING, False
    try:
        # Neither parser diagnostics nor exception strings may reach the console.
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            with warnings.catch_warnings(record=True) as emitted:
                warnings.simplefilter("always")
                try:
                    from pypdf import PdfReader
                except ImportError:
                    raise RosterError("Standalone pypdf is required.") from None

                with pdf_path.open("rb") as source:
                    pdf = PdfReader(source, strict=True)
                    pages = [page.extract_text(extraction_mode="layout") for page in pdf.pages]
        return pages, handler.count + len(emitted)
    finally:
        logger.handlers, logger.level, logger.propagate = previous


def normalized_name(name):
    # For aggregate appendix overlap only. Names never identify a record for export.
    return "".join(c for c in unicodedata.normalize("NFKC", name).casefold() if c.isalnum())


def has_name(text):
    return any(c.isalpha() for c in text) and not any(c.isdigit() for c in text)


def scan_table(body, counts, students):
    last_ordinal = 0
    previous_nis = None
    for line in body:
        ordinal = ORDINAL.match(line)
        if not ordinal:
            wrap = NAME_WRAP.fullmatch(line)
            if previous_nis is not None and wrap and has_name(wrap[1]):
                nis, name = students[-1]
                students[-1] = nis, f"{name} {wrap[1]}"
                counts["wrapped_name_lines"] += 1
            else:
                counts["unparsed_table_lines"] += 1
            previous_nis = None
            continue

        counts["student_rows"] += 1
        row_number = int(ordinal[1])
        if row_number != last_ordinal + 1:
            counts["row_number_errors"] += 1
        last_ordinal = row_number
        previous_nis = None

        tail = line[ordinal.end():].lstrip(" ")
        start = len(line) - len(tail)
        # Check NIS slot separately from name/JK cells. A blank NIS leaves
        # the next visible cell in the name column, not in the NIS column.
        if not tail or (start >= 15 and (name := DETAILS.match(tail)) and has_name(name[1])):
            counts["blank_nis_rows"] += 1
            continue

        cells = re.split(r" {2,}", tail, maxsplit=1)
        if not 7 <= start <= 9 or not NIS.fullmatch(cells[0]):
            counts["malformed_nis_rows"] += 1
            continue

        name = DETAILS.match(cells[1]) if len(cells) == 2 else None
        if not name or not has_name(name[1]):
            counts["malformed_student_rows"] += 1
            continue

        # Keep NIS as its original string, including any leading zeroes.
        previous_nis = cells[0]
        students.append((previous_nis, name[1]))


def scan_pages(pages, extraction_warnings):
    counts = Counter(dict.fromkeys((
        "attendance_tables", "non_attendance_pages", "unrecognized_pages", "student_rows",
        "blank_nis_rows", "malformed_nis_rows", "malformed_student_rows", "row_number_errors",
        "unparsed_table_lines", "wrapped_name_lines", "unlabeled_student_rows", "table_total_errors",
    ), 0))
    students = []
    appendix_names = []
    for text in pages:
        lines = [line.rstrip(" ") for line in text.splitlines() if line.strip()]
        headers = [i for i, line in enumerate(lines) if TABLE_HEADER.fullmatch(line)]
        nis_labels = [i for i, line in enumerate(lines) if NIS_HEADER.fullmatch(line)]
        footers = [i for i, line in enumerate(lines) if TABLE_END.match(line)]
        if not (headers or nis_labels or footers):
            counts["non_attendance_pages"] += 1
            if not lines:
                counts["unrecognized_pages"] += 1
            for line in lines:
                cells = re.split(r" {2,}", line.strip())
                if len(cells) >= 3 and ORDINAL.fullmatch(cells[0]) and has_name(cells[1]):
                    appendix_names.append(normalized_name(cells[1]))
            continue

        if not (len(headers) == len(nis_labels) == len(footers) == 1
                and headers[0] + 1 == nis_labels[0] < footers[0]
                and any(TITLE.match(line) for line in lines[:headers[0]])):
            counts["unrecognized_pages"] += 1
            continue

        header, footer = nis_labels[0], footers[0]
        counts["attendance_tables"] += 1
        body = lines[header + 1:footer]
        if not body or any(
            ORDINAL.match(line) or NIS_TOKEN.search(line)
            for line in lines[:headers[0]] + lines[footer:]
        ):
            counts["unrecognized_pages"] += 1
        before = counts["student_rows"]
        scan_table(body, counts, students)
        totals = TABLE_TOTALS.match(lines[footer])
        if not totals or counts["student_rows"] - before != sum(map(int, totals.groups())):
            counts["table_total_errors"] += 1

    ids = Counter(nis for nis, _ in students)
    roster_names = {normalized_name(name) for _, name in students}
    counts["unlabeled_student_rows"] = len(appendix_names)
    report = dict(counts)
    report.update(
        pages=len(pages),
        nis_length=NIS_LENGTH,
        valid_nis_rows=len(students),
        unique_nis=len(ids),
        duplicate_nis_values=sum(count > 1 for count in ids.values()),
        duplicate_nis_rows=len(students) - len(ids),
        leading_zero_nis_rows=sum(count for nis, count in ids.items() if nis.startswith("0")),
        unlabeled_rows_without_exact_name_match=sum(name not in roster_names for name in appendix_names),
        extraction_warnings=extraction_warnings,
    )
    # A page outside the recognized format cannot establish roster completeness.
    # Even an exact name match does not authorize filling in a missing NIS.
    strict, attendance_only = export_readiness(report)
    report["ready_for_export"] = strict
    report["ready_for_attendance_export"] = attendance_only
    return report, students


def check_private_path(path):
    if os.name != "nt":
        info = path.stat()
        if info.st_uid != os.getuid() or info.st_mode & (stat.S_IRWXG | stat.S_IRWXO):
            raise RosterError("Export requires an owner-only directory and file.")
        return

    # Mode bits are insufficient on Windows. Inspect effective allowed principals
    # from the inherited and explicit NTFS access rules before writing any digest.
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    env = dict(os.environ, KATALIS_ROSTER_ACL_PATH=str(path))
    env.pop("KATALIS_STUDENT_KEY", None)
    result = subprocess.run(
        [str(powershell), "-NoProfile", "-NonInteractive", "-Command", r"""
        $ErrorActionPreference = 'Stop'
        $path = $env:KATALIS_ROSTER_ACL_PATH
        $drive = [System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($path))
        if ($drive.DriveType -ne 'Fixed') { exit 1 }
        $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        # OWNER RIGHTS is scoped to the owner, checked explicitly below.
        $allowed = @($sid, 'S-1-5-18', 'S-1-5-32-544', 'S-1-3-4')
        $acl = Get-Acl -LiteralPath $path
        if ($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -ne $sid) { exit 1 }
        $sd = [System.Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
        if ($null -eq $sd.DiscretionaryAcl) { exit 1 }
        foreach ($ace in $sd.DiscretionaryAcl) {
            if ($ace -isnot [System.Security.AccessControl.CommonAce]) { exit 1 }
            if ($ace.AceQualifier -eq 'AccessAllowed' -and $ace.SecurityIdentifier.Value -notin $allowed) { exit 1 }
        }
        """],
        env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, timeout=15,
    )
    if result.returncode:
        raise RosterError("Export requires a private directory and file on a local fixed drive.")


def digest_target(path):
    parent = path.parent.resolve(strict=True)
    name = path.name
    if not name or name in (".", "..") or name.casefold() == ".git":
        raise RosterError("Export requires a new filename outside Git.")
    if os.name == "nt" and (path.is_reserved() or ":" in name or name != name.rstrip(". ")):
        raise RosterError("Export requires a regular filename.")
    target = parent / name
    if os.path.lexists(target):
        raise RosterError("Export destination already exists.")
    for folder in (parent, *parent.parents):
        if (folder.name.casefold() == ".git" or os.path.lexists(folder / ".git")
                or ((folder / "HEAD").is_file() and (folder / "objects").is_dir()
                    and (folder / "refs").is_dir())):
            raise RosterError("Export destination must be outside Git.")
    check_private_path(parent)
    return target


def write_private_lines(target, lines):
    fd, temp_name = tempfile.mkstemp(prefix=".katalis-roster-", dir=target.parent)
    temp_path = Path(temp_name)
    try:
        with os.fdopen(fd, "w", encoding="ascii", newline="\n") as file:
            check_private_path(temp_path)
            for line in lines:
                file.write(f"{line}\n")
            file.flush()
            os.fsync(file.fileno())
        # Publish a complete file without clobbering a concurrent or existing target.
        os.link(temp_path, target)
    finally:
        temp_path.unlink()


def export_roster(output_path, students, include_names):
    key_hex = os.environ.get("KATALIS_STUDENT_KEY", "")
    if not re.fullmatch(r"[0-9A-Fa-f]{64}", key_hex):
        raise RosterError("KATALIS_STUDENT_KEY must contain exactly 64 hex characters.")
    target = digest_target(output_path)
    key = bytes.fromhex(key_hex)
    def digest(nis):
        return hmac.new(key, f"nis:{nis}".encode("ascii"), hashlib.sha256).hexdigest()

    if include_names:
        lines = [json.dumps({"digest": digest(nis), "name": unicodedata.normalize("NFC", name)})
                 for nis, name in students]
    else:
        lines = [digest(nis) for nis, _ in students]
    write_private_lines(target, sorted(lines))


def main():
    parser = PrivateArgumentParser(description="Validate the local attendance PDF; report counts only.")
    parser.add_argument("--pdf", type=Path, help="local PDF (default: Downloads/ABSENSI 2026-2027.pdf)")
    parser.add_argument("--output", type=Path, help="new output file under a private directory outside Git")
    parser.add_argument("--include-names", action="store_true", help="export digest and official name as private JSONL")
    parser.add_argument(
        "--scope", choices=("strict", "attendance"), default="strict",
        help="strict requires every page to be an attendance table; attendance exports the rows from "
             "validated attendance tables only, which is allowed only with the roster owner's approval",
    )
    args = parser.parse_args()
    try:
        pdf_path = args.pdf or Path.home() / "Downloads" / "ABSENSI 2026-2027.pdf"
        if args.include_names and not args.output:
            parser.error("Named export requires an output file.")
        report, students = scan_pages(*extract_pages(pdf_path))
        print(json.dumps(report, sort_keys=True))
        ready = report["ready_for_export"] if args.scope == "strict" else report["ready_for_attendance_export"]
        if not ready:
            return 1
        if args.output is not None:
            export_roster(args.output, students, args.include_names)
    except RosterError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    except Exception:
        # Paths and exceptions from PDF parsing or file I/O may include private data.
        print("Unable to read the roster or write the private export.", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
