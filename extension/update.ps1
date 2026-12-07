# FB Comment Assistant - updater (ASCII only, works with Windows PowerShell 5.1 and PowerShell 7).
# Downloads the latest version and overwrites the files in THIS folder.
$ErrorActionPreference = 'Stop'
$dest = $PSScriptRoot
$url  = 'https://github.com/dzone-source/aff-shopee/archive/refs/heads/claude/kind-hypatia-mrt2cw.zip'
$zip  = Join-Path $env:TEMP ('fca-update-' + [guid]::NewGuid().ToString() + '.zip')
$tmp  = Join-Path $env:TEMP ('fca-update-' + [guid]::NewGuid().ToString())

function Get-Ver($dir) {
  try { return (Get-Content -Raw -Path (Join-Path $dir 'manifest.json') | ConvertFrom-Json).version } catch { return '?' }
}

Write-Host '=== FB Comment Assistant - cap nhat ==='
Write-Host ('Thu muc plugin : ' + $dest)
$old = Get-Ver $dest
Write-Host ('Phien ban hien tai: ' + $old)
try {
  if (-not (Test-Path (Join-Path $dest 'manifest.json'))) {
    throw 'Khong thay manifest.json trong thu muc nay. Hay chay update.bat nam CUNG thu muc voi manifest.json.'
  }
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
  Write-Host 'Dang tai ban moi tu GitHub...'
  Invoke-WebRequest -Uri ($url + '?t=' + [DateTime]::UtcNow.Ticks) -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $root = Get-ChildItem -Path $tmp -Directory | Select-Object -First 1
  $src  = Join-Path $root.FullName 'extension'
  if (-not (Test-Path (Join-Path $src 'manifest.json'))) { throw 'File tai ve khong co thu muc extension.' }
  $new = Get-Ver $src
  Write-Host ('Phien ban moi nhat: ' + $new)
  # Do not overwrite update.bat while it is running.
  Get-ChildItem -Path $src -Force | Where-Object { $_.Name -ne 'update.bat' } | ForEach-Object {
    Copy-Item -Path $_.FullName -Destination $dest -Recurse -Force
  }
  $now = Get-Ver $dest
  Write-Host ''
  if ($now -eq $new) {
    Write-Host ('THANH CONG: ' + $old + ' -> ' + $now) -ForegroundColor Green
    Write-Host 'Buoc tiep: vao chrome://extensions bam nut tai lai (vong tron) o plugin,'
    Write-Host 'hoac bam "Tai lai plugin" trong popup. Kiem tra so phien ban hien ' $now
    Write-Host ''
    Write-Host 'LUU Y: chrome://extensions phai dang tro toi DUNG thu muc tren (dong "Loaded from" / "Da tai tu").'
  } else {
    Write-Host ('Chua cap nhat duoc: thu muc van la ' + $now) -ForegroundColor Yellow
  }
} catch {
  Write-Host ''
  Write-Host ('LOI: ' + $_.Exception.Message) -ForegroundColor Red
  Write-Host 'Hay chup man hinh cua so nay gui lai.'
} finally {
  Remove-Item -Path $zip -Force -ErrorAction SilentlyContinue
  Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
