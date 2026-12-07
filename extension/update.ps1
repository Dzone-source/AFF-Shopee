# Tải bản mới nhất của FB Comment Assistant và ghi đè vào chính thư mục này.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dest = $PSScriptRoot
$url  = 'https://github.com/dzone-source/aff-shopee/archive/refs/heads/claude/kind-hypatia-mrt2cw.zip'
$zip  = Join-Path $env:TEMP 'fca-update.zip'
$tmp  = Join-Path $env:TEMP 'fca-update'
try {
  Write-Host "Dang tai ban moi..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $root = Get-ChildItem $tmp -Directory | Select-Object -First 1
  $src  = Join-Path $root.FullName 'extension'
  if (-not (Test-Path (Join-Path $src 'manifest.json'))) { throw "Khong tim thay thu muc extension trong file tai ve." }
  # Không ghi đè update.bat khi nó đang chạy.
  Get-ChildItem $src -Force | Where-Object { $_.Name -ne 'update.bat' } |
    ForEach-Object { Copy-Item $_.FullName -Destination $dest -Recurse -Force }
  $ver = (Get-Content (Join-Path $dest 'manifest.json') -Raw | ConvertFrom-Json).version
  Write-Host ""
  Write-Host "Da cap nhat len phien ban $ver tai: $dest"
  Write-Host "Bay gio vao chrome://extensions bam nut tai lai (vong tron) o plugin,"
  Write-Host "hoac bam 'Tai lai plugin' trong popup."
} catch {
  Write-Host "LOI: $($_.Exception.Message)" -ForegroundColor Red
} finally {
  Remove-Item $zip -Force -ErrorAction SilentlyContinue
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
