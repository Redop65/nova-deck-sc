"""Build from reviewed Git index only. Never package the working config folder."""
from pathlib import Path
import argparse
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / ".nova-build"
PAYLOAD = (
    "app", "frontend", "assets/icons", "NOVA_7A/nova7a", "NOVA_7A/RSI-LICENSE.txt",
    "NOVA_7A/LEEME.txt", "NOVA_7B", "tools", "examples", "tests/fixtures",
    "README.md", "docs/phase-7c*.md", "start.bat", "start-test.bat",
    "probar-cabina.bat", "start-uex.bat", "actualizar-nova.bat", "create-shortcut.ps1",
)
DEFAULTS = ("config/buttons.json", "config/mfd.json", "config/settings.example.json")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def export(tree, target, paths):
    with tempfile.TemporaryDirectory() as temp:
        archive = Path(temp) / "files.zip"
        git("archive", "--format=zip", "--output", str(archive), tree, "--", *paths)
        if target.exists():
            if target.resolve().parent != BUILD.resolve() or target.name not in ("payload", "templates"):
                raise RuntimeError("Invalid staging directory")
            shutil.rmtree(target)
        with zipfile.ZipFile(archive) as bundle:
            bundle.extractall(target)


def build(smoke):
    # Embeddable Python omits Tcl/Tk. Use the matching Windows CPython distribution.
    if sys.version_info[:3] != (3, 12, 10) or sys.maxsize <= 2**32:
        raise RuntimeError("Use CPython 3.12.10 x64 with Tcl/Tk for the bundled runtime.")
    python = Path(sys.base_prefix)
    runtime = BUILD / "runtime"
    for binary in ("_tkinter.pyd", "tcl86t.dll", "tk86t.dll", "zlib1.dll"):
        shutil.copyfile(python / "DLLs" / binary, runtime / binary)
    for source, dest in [("Lib/tkinter", "libs/tkinter"), ("tcl/tk8.6", "tcl/tk8.6"),
                         ("tcl/tcl8.6", "tcl/tcl8.6"), ("tcl/tcl8", "tcl/tcl8")]:
        shutil.copytree(python / source, runtime / dest, dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "demos"))
    subprocess.run([str(runtime / "python.exe"), "-B", "-c", "import _tkinter"], check=True)
    tree = git("write-tree").decode().strip()
    for file in DEFAULTS:
        if git("rev-parse", f"{tree}:{file}") != git("rev-parse", f"HEAD:{file}"):
            raise RuntimeError("Refusing staged config change: " + file)
    export(tree, BUILD / "payload", PAYLOAD)
    export("HEAD", BUILD / "templates", DEFAULTS)
    version = re.search(r'APP_VERSION = "(\d+\.\d+\.\d+)"',
                        (BUILD / "payload/app/version.py").read_text()).group(1)
    subprocess.run([str(BUILD / "compiler/ISCC.exe"), "/Qp", "/DNovaVersion=" + version,
                    *(["/DSmoke"] if smoke else []), str(ROOT / "windows/nova.iss")],
                   cwd=ROOT, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--smoke", action="store_true")
    build(parser.parse_args().smoke)
