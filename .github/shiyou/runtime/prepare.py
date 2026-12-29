"""Assemble the pinned Windows x64 runtime in CI, without changing the build host's PATH or installing any MSI."""
import base64
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

here = Path(__file__).resolve().parent
repo = here.parents[2]
out = Path(sys.argv[1]).resolve()
tools = out / "runtime"
tools.mkdir(parents=True, exist_ok=True)
temp = tempfile.TemporaryDirectory()
cache = Path(temp.name)


def download(url, file, sha=None):
    file.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["curl.exe", "-fsSL", "--retry", "5", "--retry-all-errors", "--connect-timeout", "30",
                    "-o", file, url], check=True)
    if sha:
        with file.open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != sha:
                raise RuntimeError(f"Invalid digest for {file.name}")


def unpack(folder, exe, url, sha):
    archive = cache / (folder + ".zip")
    download(url, archive, sha)
    target = cache / folder
    with zipfile.ZipFile(archive) as z:
        z.extractall(target)
    root = next(target.rglob(exe)).relative_to(target)
    tree = target / root.parts[0] if len(root.parts) > 1 else target
    shutil.move(tree, tools / folder)


fonts = (repo / "packages/desktop/crates/office-protocol/src/cjk.rs").read_text("utf-8")
version = re.search(r'VERSION: &str = "([^"]+)"', fonts)[1]
base = re.search(r'BASE_URL: &str = "([^"]+)"', fonts)[1]
entries = re.findall(r'\("([^"]+)", [\d_]+, "([a-f0-9]{64})"\)', fonts)
if len(entries) != 6:
    raise RuntimeError("Check the Office font manifest")
for name, sha in entries:
    download(f"{base}/{name}", out / "office-fonts/cjk" / version / name, sha)
for name in ["LICENSE", "LICENSES/OFL-NotoCJK.txt", "LICENSES/Apache-2.0-nam-files.txt"]:
    download(base.removesuffix("/assets") + "/" + name, out / "office-fonts" / name)

# Keep the skill copy pristine in git. The launcher checks its adjacent engine before any fallback.
scripts = Path("skills/impeccable/scripts")
version = (repo / "packages/shiyou" / scripts / "VERSION").read_text().strip()
asset = "impeccable-windows-x64.exe"
checks = (repo / "packages/shiyou" / scripts / "engine-checksums.txt").read_text().splitlines()
digest = next(line.split()[2] for line in checks if line.startswith(f"{version} {asset} "))
download(f"https://github.com/pbakaus/impeccable/releases/download/engine-v{version}/{asset}",
         out / scripts / "bin/windows-x64/impeccable.exe", digest)

# The evaluation HTML can be saved anywhere. Inline the verified script in the portable template.
sheet = cache / "xlsx.js"
download("https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js", sheet)
data = sheet.read_bytes()
if base64.b64encode(hashlib.sha384(data).digest()).decode() != "EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT":
    raise RuntimeError("SheetJS integrity mismatch")
viewer = Path("skills/opencode-skill-creator/templates/viewer.html")
html = (repo / "packages/shiyou" / viewer).read_text("utf-8")
if html.count("<!-- SHIYOU_SHEETJS -->") != 1:
    raise RuntimeError("Review the SheetJS insertion point")
(out / viewer).parent.mkdir(parents=True, exist_ok=True)
(out / viewer).write_text(html.replace("<!-- SHIYOU_SHEETJS -->",
    '<script src="data:text/javascript;base64,' + base64.b64encode(data).decode() + '"></script>'), encoding="utf-8")

# Isolated CPython. Wheels are for the embedded interpreter, not the runner's Python.
unpack("python", "python.exe", "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip",
       "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3")
python = tools / "python"
site = python / "Lib/site-packages"
subprocess.run([sys.executable, "-m", "pip", "install", "--target", site, "--python-version", "3.12",
                "--platform", "win_amd64", "--abi", "cp312", "--implementation", "cp", "--no-deps",
                "--no-compile", "--only-binary=:all:", "--require-hashes", "-r", here / "requirements.txt"], check=True)
# pip-generated launchers are bound to the runner. Only expose relocatable entrypoints.
shutil.rmtree(site / "Scripts", ignore_errors=True)
shutil.rmtree(site / "bin", ignore_errors=True)
(python / "python312._pth").write_text("python312.zip\n.\nLib/site-packages\nimport site\n", "ascii")
shutil.copy2(python / "python.exe", python / "python3.exe")
shutil.copy2(here / "sitecustomize.py", python)
(python / "markitdown.cmd").write_text('@echo off\n"%~dp0python.exe" -m markitdown %*\n', "ascii")
unpack("node", "node.exe", "https://nodejs.org/dist/v22.22.0/node-v22.22.0-win-x64.zip",
       "c97fa376d2becdc8863fcd3ca2dd9a83a9f3468ee7ccf7a6d076ec66a645c77a")
node = tools / "node"
for item in node.iterdir():
    if item.is_dir():
        shutil.rmtree(item)
    elif item.name.lower() not in {"node.exe", "license", "readme.md"}:
        item.unlink()
for file in ["package.json", "package-lock.json", "intranet.cjs"]:
    shutil.copy2(here / file, node)
subprocess.run(["npm.cmd", "ci", "--ignore-scripts", "--no-bin-links", "--no-audit", "--no-fund"], cwd=node, check=True)

unpack("pandoc", "pandoc.exe", "https://github.com/jgm/pandoc/releases/download/3.15/pandoc-3.15-windows-x86_64.zip",
       "e2a4ef90759932b574f4e4afcf624b7f8b9b14cbba8744e86266a9096d351247")
unpack("poppler", "pdftoppm.exe", "https://github.com/oschwartz10612/poppler-windows/releases/download/v26.09.0-0/Release-26.09.0-0.zip",
       "7a6f256a0ddf7536182246a5733331bf4677cbcc34f4663774947ad34556c8d0")
unpack("qpdf", "qpdf.exe", "https://github.com/qpdf/qpdf/releases/download/v12.4.4/qpdf-12.4.4-msvc64.zip",
       "1923ff288877af3ed67dcf3cfa2ef17eebb7e7b230f6775beeb2aa85dbd6cdad")
ocr = tools / "ocr"
download("https://github.com/tesseract-ocr/tesseract/releases/download/5.5.6/tesseract-ocr-w64-setup-5.5.6.20261219.exe",
         cache / "ocr.exe", "094084a2c183be3b2d834ae5e15a942ebb85695ea164b1364e50d650c931d7e8")
subprocess.run(["7z", "x", cache / "ocr.exe", "-o" + str(ocr), "-y", "-x!$PLUGINSDIR"], check=True)
for lang, sha in {
    "chi_sim": "a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730",
    "eng": "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
}.items():
    download(f"https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd/{lang}.traineddata",
             ocr / "tessdata" / (lang + ".traineddata"), sha)

# Extract the verified MSI on the runner. Setup deploys only the relocatable application tree.
msi = "26.8.4/win/x86_64/LibreOffice_26.8.4_Win_x86-64.msi"
for channel in ["stable", "old"]:
    try:
        base = "https://download.documentfoundation.org/libreoffice/stable/" if channel == "stable" else "https://downloadarchive.documentfoundation.org/libreoffice/old/"
        download(base + msi, cache / "LibreOffice.msi",
                 "ee44cbdb322e78eb730ccc4f6a3363443f71918b8ac7970dd3297a44da4588db")
        break
    except subprocess.CalledProcessError:
        if channel == "old":
            raise

image = cache / "office-image"
subprocess.run(["msiexec.exe", "/a", cache / "LibreOffice.msi", "/qn", "/norestart",
                f"TARGETDIR={image}"], check=True, timeout=600)
program, = image.rglob("program/soffice.exe")
shutil.move(program.parent.parent, tools / "LibreOffice")

temp.cleanup()
