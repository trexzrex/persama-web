import importlib.util
import unittest
from pathlib import Path


def load_roster():
    path = Path(__file__).resolve().parents[1] / "scripts" / "katalis-student-roster.py"
    spec = importlib.util.spec_from_file_location("katalis_student_roster", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


roster = load_roster()

CLEAN = dict(
    non_attendance_pages=13, unrecognized_pages=0, blank_nis_rows=0, malformed_nis_rows=0,
    malformed_student_rows=0, row_number_errors=0, unparsed_table_lines=0, duplicate_nis_rows=0,
    table_total_errors=0, extraction_warnings=0,
)


class ExportReadinessTest(unittest.TestCase):
    def test_attendance_scope_accepts_pages_without_attendance_tables(self):
        report = dict(CLEAN, unique_nis=953)
        strict, attendance = roster.export_readiness(report)
        self.assertFalse(strict)
        self.assertTrue(attendance)

    def test_attendance_scope_still_rejects_nis_integrity_errors(self):
        for field in ("blank_nis_rows", "malformed_nis_rows", "malformed_student_rows",
                      "row_number_errors", "unparsed_table_lines", "duplicate_nis_rows",
                      "table_total_errors", "extraction_warnings", "unrecognized_pages"):
            with self.subTest(field=field):
                report = dict(CLEAN, unique_nis=953, **{field: 1})
                self.assertEqual(roster.export_readiness(report), (False, False))

    def test_attendance_scope_rejects_an_empty_roster(self):
        report = dict(CLEAN, unique_nis=0)
        self.assertEqual(roster.export_readiness(report), (False, False))

    def test_strict_scope_stays_strict(self):
        report = dict(CLEAN, unique_nis=953, non_attendance_pages=0)
        self.assertEqual(roster.export_readiness(report), (True, True))


if __name__ == "__main__":
    unittest.main()
