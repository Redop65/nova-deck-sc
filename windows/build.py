"""Build from reviewed Git index only. Never package the working config folder."""
from pathlib import Path
import argparse
import re
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / ".nova-build"
PAYLOAD = (
    "app", "frontend", "assets/icons", "NOVA_7A/nova7a", "NOVA_7A/RSI-LICENSE.txt",
    "NOVA_7A/LEEME.txt", "NOVA_7B", "tools", "examples", "tests/fixtures",
    "README.md", "docs/phase-7c*.md", "start.bat", "start-test.bat",
    "probar-cabina.bat", "actualizar-nova.bat", "create-shortcut.ps1",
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
