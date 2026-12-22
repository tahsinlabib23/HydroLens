"""Run one HydroLens script with no console window, append its output to a log, and pass its exit code on.

Used by the Windows scheduled jobs: with a visible window, closing it stops the job half way.
  pythonw scripts/run_job_hidden.pyw <log file> <script> [arguments]
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    log, script, *args = sys.argv[1:]
    log_path = ROOT / log
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("ab") as out:
        return subprocess.run([str(Path(sys.executable).with_name("python.exe")), "-u", script, *args], cwd=ROOT,
                              stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT,
                              creationflags=subprocess.CREATE_NO_WINDOW).returncode


if __name__ == "__main__":
    sys.exit(main())
