# Run the actual programs in the staged installer without the runner's search path.
param([string] $Stage, [switch] $ToolsOnly)
$ErrorActionPreference = 'Stop'
$tools = Join-Path $Stage 'runtime'
if (!$ToolsOnly) {
    foreach ($file in @('OpenCode Browser Engine\libcef.dll', 'OpenCode Browser Engine\opencode-browser-engine.dll',
        'OpenCode Browser Engine\opencode-browser-engine.exe', 'OpenCode Office Engine\opencode-office-engine.exe',
        'opencode-desktop.exe')) {
        if (!(Test-Path -LiteralPath (Join-Path $Stage $file) -PathType Leaf)) { throw "Missing $file" }
    }
}
if (!(Test-Path "$Stage\skills\impeccable\scripts\bin\windows-x64\impeccable.exe") -or !(Test-Path "$Stage\runtime\optional\LibreOffice.msi")) {
    throw 'Missing offline Impeccable or LibreOffice payload'
}
if (Test-Path "$Stage\skills\mineru") { throw 'Unexpected MinerU skill' }
if ((Get-Content -Raw "$Stage\skills\opencode-skill-creator\templates\viewer.html") -notmatch 'data:text/javascript;base64,') {
    throw 'Missing offline spreadsheet viewer'
}
$env:PATH = "$tools\python;$tools\node;$tools\pandoc;$tools\poppler\Library\bin;$tools\qpdf\bin;$tools\ocr;$env:SystemRoot\System32;$env:SystemRoot"
$env:NODE_PATH = "$tools\node\node_modules"
$env:NODE_OPTIONS = '--require "' + "$tools\node\intranet.cjs".Replace('\', '/') + '"'
$env:TESSDATA_PREFIX = "$tools\ocr\tessdata"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PIP_NO_INDEX = '1'
$env:NPM_CONFIG_OFFLINE = 'true'
Push-Location (Split-Path $Stage -Parent)
try {
    @'
from docx import Document
from pptx import Presentation
import openpyxl, pandas, pypdf, pdfplumber, reportlab, pypdfium2, pytesseract, markitdown, socket
doc = Document()
doc.add_paragraph("离线文档")
doc.save("sample.docx")
assert Document("sample.docx").paragraphs[0].text == "离线文档"
book = openpyxl.Workbook()
book.active["A1"] = "离线表格"
book.save("sample.xlsx")
slides = Presentation()
slides.slides.add_slide(slides.slide_layouts[0])
slides.save("sample.pptx")
assert {"chi_sim", "eng"} <= set(pytesseract.get_languages())
try:
    socket.create_connection(("192.0.2.1", 443), timeout=1)
except PermissionError:
    pass
else:
    raise RuntimeError("Python network policy missing")
'@ | python -X utf8 -
    if ($LASTEXITCODE) { throw 'Offline Python smoke check failed' }
    node -e 'for (const m of ["docx","pptxgenjs","sharp","react","react-dom","react-icons"]) require(m); require("node:assert").throws(() => require("node:net").connect(443,"192.0.2.1"),{code:"EACCES"})'
    if ($LASTEXITCODE) { throw 'Offline Node smoke check failed' }
    foreach ($cmd in @('qpdf', 'pdftoppm', 'pandoc', 'tesseract')) {
        $arg = if ($cmd -eq 'pdftoppm') { '-v' } else { '--version' }
        & $cmd $arg
        if ($LASTEXITCODE) { throw "$cmd failed" }
    }
    if ($ToolsOnly) { return }
    foreach ($ext in @('docx','xlsx','pptx')) {
        $lines = & "$Stage\opencode-desktop.exe" --office-check "$PWD\sample.$ext" | Out-String
        Write-Host $lines
        if ($LASTEXITCODE -or $lines -notmatch 'installed sidecar verified') { throw "Office engine failed for $ext" }
    }
} finally { Pop-Location }
