#!/usr/bin/env python3
"""
scripts/check_environment.py
Standard-library-only environment and dependency diagnostic for SmishX-Paper.

Checks:
1. Python version and operating system platform.
2. Required and optional Python packages (via importlib.util, avoiding expensive imports).
3. Node.js and npm availability (required for crawler.js screenshot capture).
4. Environment variables presence (without printing sensitive values).
5. Local repository paths and data file integrity.

Exit codes:
- 0: All essential repository files and Python environment checks passed.
- 1: Critical files missing or Python version incompatible.
"""

import sys
import os
import platform
import shutil
import subprocess
import importlib.util
from pathlib import Path


# Minimum recommended Python version
MIN_PYTHON = (3, 8)
REC_PYTHON = (3, 9)

# Required and optional python packages (package_name: import_name)
REQUIRED_PACKAGES = {
    "requests": "requests",
    "openai": "openai",
    "python-whois": "whois",
    "typing-extensions": "typing_extensions",
}

OPTIONAL_PACKAGES = {
    "python-dotenv": "dotenv",
    "pytest": "pytest",
}

# Environment variables to verify
API_KEY_NAMES = [
    "OPENAI_API_KEY",
    "JINA_API_KEY",
    "GOOGLE_CLOUD_API_KEY",
    "GOOGLE_SEARCH_ENGINE_ID",
]

# Required local repository paths (relative to repo root)
REQUIRED_PATHS = [
    "main.py",
    "config.py",
    "crawler.js",
    "requirements.txt",
    "data/dataset.csv",
    "UserStudy/UserStudyMaterials.md",
    "UserStudy/UserStudyCodebook.md",
]


def print_header(title: str):
    print(f"\n{'=' * 60}")
    print(f" {title}")
    print(f"{'=' * 60}")


def check_python_and_platform() -> bool:
    print_header("1. System and Python Platform")
    py_ver = sys.version_info
    py_ver_str = f"{py_ver.major}.{py_ver.minor}.{py_ver.micro}"
    os_info = f"{platform.system()} {platform.release()} ({platform.machine()})"

    print(f"  Operating System : {os_info}")
    print(f"  Python Version   : {py_ver_str} ({sys.executable})")

    if py_ver < MIN_PYTHON:
        print(f"  [FAIL] Python {MIN_PYTHON[0]}.{MIN_PYTHON[1]}+ is required. Found: {py_ver_str}")
        return False
    elif py_ver < REC_PYTHON:
        print(f"  [WARN] Python {REC_PYTHON[0]}.{REC_PYTHON[1]}+ is recommended. Found: {py_ver_str}")
        return True
    else:
        print(f"  [PASS] Python version meets requirements ({py_ver_str} >= {MIN_PYTHON[0]}.{MIN_PYTHON[1]})")
        return True


def check_python_packages() -> tuple[int, int]:
    print_header("2. Python Packages (Lightweight Check)")
    missing_required = 0
    missing_optional = 0

    print("  Required Dependencies:")
    for pkg_display, module_name in REQUIRED_PACKAGES.items():
        spec = importlib.util.find_spec(module_name)
        if spec is not None:
            print(f"    [PASS] {pkg_display:<18} (module '{module_name}' found)")
        else:
            print(f"    [WARN] {pkg_display:<18} (module '{module_name}' NOT installed)")
            missing_required += 1

    print("\n  Optional / Recommended Dependencies:")
    for pkg_display, module_name in OPTIONAL_PACKAGES.items():
        spec = importlib.util.find_spec(module_name)
        if spec is not None:
            print(f"    [PASS] {pkg_display:<18} (module '{module_name}' found)")
        else:
            print(f"    [INFO] {pkg_display:<18} (module '{module_name}' not installed)")
            missing_optional += 1

    if missing_required > 0:
        print(f"\n  [NOTE] {missing_required} required package(s) missing. Run: pip install -r requirements.txt")
    else:
        print("\n  [PASS] All core Python packages are available.")

    return missing_required, missing_optional


def check_nodejs() -> bool:
    print_header("3. Node.js & npm (For Web Crawler)")
    node_bin = shutil.which("node")
    npm_bin = shutil.which("npm")

    node_ok = False
    if node_bin:
        try:
            res = subprocess.run([node_bin, "-v"], capture_output=True, text=True, check=True)
            node_ver = res.stdout.strip()
            print(f"  [PASS] Node.js executable : {node_bin} ({node_ver})")
            node_ok = True
        except Exception as e:
            print(f"  [WARN] Node.js found at {node_bin} but failed to run: {e}")
    else:
        print("  [WARN] Node.js is not found on PATH. Required only if running live URL screenshot capture.")

    if npm_bin:
        try:
            res = subprocess.run([npm_bin, "-v"], capture_output=True, text=True, check=True)
            npm_ver = res.stdout.strip()
            print(f"  [PASS] npm executable     : {npm_bin} ({npm_ver})")
        except Exception:
            pass
    else:
        print("  [INFO] npm is not found on PATH.")

    return node_ok


def check_environment_variables(repo_root: Path):
    print_header("4. API Credentials Configuration (Presence Only)")
    # Attempt to load .env if available
    dotenv_spec = importlib.util.find_spec("dotenv")
    env_file = repo_root / ".env"
    if env_file.exists():
        print(f"  Found local .env file: {env_file}")
        if dotenv_spec is not None:
            try:
                import dotenv
                dotenv.load_dotenv(dotenv_path=env_file)
            except Exception:
                pass
    else:
        print("  No .env file found (copy .env.example to .env to set local keys).")

    placeholder_needles = ["your_", "placeholder", "xxx", "insert"]

    for var_name in API_KEY_NAMES:
        val = os.getenv(var_name)
        if not val:
            print(f"    [UNSET]   {var_name:<26} : Not set in environment")
        else:
            is_placeholder = any(needle in val.lower() for needle in placeholder_needles) or len(val.strip()) < 8
            if is_placeholder:
                print(f"    [DEFAULT] {var_name:<26} : Set to placeholder value (needs real key)")
            else:
                print(f"    [SET]     {var_name:<26} : Configured (length: {len(val)} chars)")


def check_repository_paths(repo_root: Path) -> bool:
    print_header("5. Repository File Integrity")
    all_ok = True

    for rel_path in REQUIRED_PATHS:
        full_path = repo_root / rel_path
        if full_path.exists():
            size = full_path.stat().st_size
            print(f"  [PASS] {rel_path:<36} ({size:,} bytes)")
        else:
            print(f"  [FAIL] {rel_path:<36} MISSING")
            all_ok = False

    return all_ok


def main() -> int:
    # Determine repo root (parent directory of scripts/)
    script_dir = Path(__file__).resolve().parent
    repo_root = script_dir.parent

    print(f"SmishX Environment Diagnostic")
    print(f"Repository Root: {repo_root}")

    py_ok = check_python_and_platform()
    missing_req, _ = check_python_packages()
    check_nodejs()
    check_environment_variables(repo_root)
    paths_ok = check_repository_paths(repo_root)

    print_header("Summary")
    if not py_ok:
        print("  [ERROR] Incompatible Python version.")
        return 1
    if not paths_ok:
        print("  [ERROR] Critical repository files are missing.")
        return 1
    if missing_req > 0:
        print(f"  [NOTICE] Repository structure intact, but {missing_req} Python package(s) missing for full execution.")
        print("           Run: pip install -r requirements.txt")
        return 0

    print("  [SUCCESS] Environment meets all initial reproduction setup criteria.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
