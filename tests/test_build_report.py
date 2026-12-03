"""Unit tests for scripts/build_report.py."""
import sys
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "scripts"))

import build_report  # noqa: E402


class ClassifyTests(unittest.TestCase):
    def test_approved_is_success(self):
        self.assertTrue(build_report.is_success({"Status": "Approved"}))

    def test_declined_is_failure(self):
        self.assertFalse(build_report.is_success({"Status": "Declined"}))

    def test_error_is_failure(self):
        self.assertFalse(build_report.is_success({"Status": "Error"}))

    def test_missing_status_is_failure(self):
        self.assertFalse(build_report.is_success({}))


class SummarizeTests(unittest.TestCase):
    def test_basic_summary(self):
        rows = [
            {"Amount": "100", "Status": "Approved"},
            {"Amount": "200", "Status": "Approved"},
            {"Amount": "50", "Status": "Declined"},
            {"Amount": "1985.15", "Status": "Approved"},
        ]
        stats = build_report.summarize(rows)
        self.assertAlmostEqual(stats["max_amount"], 1985.15)
        self.assertAlmostEqual(stats["avg_amount"], (100 + 200 + 50 + 1985.15) / 4)
        self.assertEqual(stats["success_count"], 3)
        self.assertEqual(stats["failure_count"], 1)

    def test_ratio_phrase_seventy_thirty(self):
        rows = [{"Amount": "1", "Status": "Approved"}] * 7 + [
            {"Amount": "1", "Status": "Declined"}
        ] * 3
        stats = build_report.summarize(rows)
        self.assertEqual(
            stats["ratio_phrase"], "About 70% success to 30% failure."
        )

    def test_empty_input(self):
        stats = build_report.summarize([])
        self.assertEqual(stats["max_amount"], 0)
        self.assertEqual(stats["avg_amount"], 0)
        self.assertEqual(stats["success_count"], 0)
        self.assertEqual(stats["failure_count"], 0)
        self.assertEqual(stats["ratio_phrase"], "No transactions recorded.")


class CchCountsTests(unittest.TestCase):
    def test_counts_by_merchant(self):
        rows = [
            {"MerchantName": "sample_cch"},
            {"MerchantName": "sample_cch"},
            {"MerchantName": "demo_cch"},
        ]
        counts = build_report.counts_by_merchant(rows)
        self.assertEqual(counts["sample_cch"], 2)
        self.assertEqual(counts["demo_cch"], 1)


if __name__ == "__main__":
    unittest.main()
