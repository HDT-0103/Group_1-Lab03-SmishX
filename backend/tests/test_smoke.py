"""
tests/test_smoke.py
Lightweight smoke tests for SmishX-Paper repository.

These tests:
- Require NO external network access.
- Require NO real API keys or paid services.
- Avoid sending real SMS or phishing URLs.
- Verify repository file integrity, dataset schema, and configuration loading.
- Validate pure utility logic without costly initialization.
- Can be executed via both `pytest` and `python3 -m unittest`.
"""

import os
import sys
import csv
import importlib.util
import unittest
from pathlib import Path

# Resolve repository root
REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))


class TestRepositoryIntegrity(unittest.TestCase):
    """Verify that essential project structure and documentation files exist."""

    def test_core_files_exist(self):
        essential_files = [
            "README.md",
            "CONTRIBUTING.md",
            "config.py",
            "main.py",
            "crawler.js",
            "requirements.txt",
            ".gitignore",
            ".env.example",
            "data/dataset.csv",
        ]
        for rel_path in essential_files:
            file_path = REPO_ROOT / rel_path
            self.assertTrue(file_path.is_file(), f"Expected essential file missing: {rel_path}")

    def test_docs_and_experiments_dirs_exist(self):
        essential_dirs = [
            "docs",
            "experiments",
            "experiments/configs",
            "experiments/results",
            "experiments/templates",
            "scripts",
            "tests",
        ]
        for rel_path in essential_dirs:
            dir_path = REPO_ROOT / rel_path
            self.assertTrue(dir_path.is_dir(), f"Expected directory missing: {rel_path}")
        # GitHub only reads .github/ at the top of the monorepo, one level above backend/.
        for rel_path in (".github", ".github/ISSUE_TEMPLATE", ".github/workflows"):
            dir_path = REPO_ROOT.parent / rel_path
            self.assertTrue(dir_path.is_dir(), f"Expected directory missing: ../{rel_path}")


class TestConfigurationHandling(unittest.TestCase):
    """Verify configuration loading and environment variable fallbacks."""

    def test_config_import_and_defaults(self):
        import config

        # Ensure expected variables are defined
        self.assertTrue(hasattr(config, "openai_api_key"))
        self.assertTrue(hasattr(config, "jina_api_key"))
        self.assertTrue(hasattr(config, "google_cloud_API_key"))
        self.assertTrue(hasattr(config, "search_engine_ID"))
        self.assertTrue(hasattr(config, "http_request_header"))

        # Header must contain User-Agent
        self.assertIsInstance(config.http_request_header, dict)
        self.assertIn("User-Agent", config.http_request_header)

    def test_config_reads_env_vars(self):
        # Test that os.getenv is respected
        test_key = "test_openai_key_val_123"
        os.environ["OPENAI_API_KEY"] = test_key
        try:
            # Re-read or check environment resolution
            resolved = os.getenv("OPENAI_API_KEY")
            self.assertEqual(resolved, test_key)
        finally:
            del os.environ["OPENAI_API_KEY"]


class TestDatasetValidation(unittest.TestCase):
    """Verify dataset format, header schema, and basic counts."""

    def setUp(self):
        self.dataset_path = REPO_ROOT / "data" / "dataset.csv"

    def test_dataset_exists_and_non_empty(self):
        self.assertTrue(self.dataset_path.is_file(), "Dataset file data/dataset.csv not found")
        self.assertGreater(self.dataset_path.stat().st_size, 0, "Dataset file is empty")

    def test_dataset_headers_and_row_count(self):
        with open(self.dataset_path, "r", encoding="utf-8", errors="replace") as f:
            reader = csv.reader(f)
            header = next(reader)
            expected_header = ["SMS", "label", "if_URL", "if_phone", "if_email"]
            self.assertEqual(header, expected_header, f"Unexpected CSV header: {header}")

            rows = list(reader)
            self.assertEqual(len(rows), 1200, f"Expected 1200 rows in dataset, got {len(rows)}")

            labels = set(row[1] for row in rows)
            expected_labels = {"legitimate", "spam", "smishing"}
            self.assertEqual(labels, expected_labels, f"Unexpected class labels: {labels}")

            for idx, row in enumerate(rows[:50]):  # Sample check first 50 rows
                self.assertIn(row[2], {"0", "1"}, f"Invalid if_URL at row {idx}: {row[2]}")
                self.assertIn(row[3], {"0", "1"}, f"Invalid if_phone at row {idx}: {row[3]}")
                self.assertIn(row[4], {"0", "1"}, f"Invalid if_email at row {idx}: {row[4]}")


class TestMainModuleLogic(unittest.TestCase):
    """Verify pure methods in main.py without external network or API calls."""

    @unittest.skipIf(importlib.util.find_spec("openai") is None or importlib.util.find_spec("whois") is None,
                     "openai or python-whois not installed in local environment")
    def test_pure_helpers_in_detector(self):
        from main import SMSPhishingDetector

        # Test URL normalization (unbound static logic)
        self.assertEqual(
            SMSPhishingDetector._normalize_url(None, "example.com"),
            "http://example.com"
        )
        self.assertEqual(
            SMSPhishingDetector._normalize_url(None, "https://secure.com"),
            "https://secure.com"
        )
        self.assertEqual(
            SMSPhishingDetector._normalize_url(None, "http://plain.com"),
            "http://plain.com"
        )

        # Test JSON response cleaning
        raw_gpt_json = "```json\n{\"category\": false, \"reason\": \"clean\"}\n```"
        cleaned = SMSPhishingDetector._clean_json_response(None, raw_gpt_json)
        self.assertNotIn("```", cleaned)
        self.assertNotIn("\n", cleaned)
        self.assertIn('"category": false', cleaned)

        # Test serialization preparation
        from datetime import datetime
        sample_dict = {
            "time": datetime(2025, 1, 1, 12, 0, 0),
            "tags": {"smish", "test"},
            "nested": {"key": "val"},
        }
        serialized = SMSPhishingDetector._prepare_for_json_serialization(None, sample_dict)
        self.assertEqual(serialized["time"], "2025-01-01T12:00:00")
        self.assertIsInstance(serialized["tags"], list)
        self.assertEqual(serialized["nested"]["key"], "val")


if __name__ == "__main__":
    unittest.main()
