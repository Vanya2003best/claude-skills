# Ставит или обновляет движок math-reel в рабочую папку (по умолчанию ~\math-reels).
#   powershell -ExecutionPolicy Bypass -File <папка движка>\install.ps1 [-Dir C:\путь] [-Interactive]
# Свои правки человека в рабочей папке не затирает: если файл менялся и в новой версии тоже другой —
# новая версия кладётся рядом как <файл>.new, а скрипт называет такие файлы.
param([string]$Dir = (Join-Path $HOME 'math-reels'), [switch]$Interactive)
$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot
New-Item -ItemType Directory -Force $Dir | Out-Null
$manPath = Join-Path $Dir '.engine-manifest.json'
$old = @{}
if (Test-Path $manPath) { (Get-Content $manPath -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $old[$_.Name] = $_.Value } }
$new = [ordered]@{}; $kept = @(); $copied = 0
foreach ($f in Get-ChildItem $src -Recurse -File) {
	$rel = $f.FullName.Substring($src.Length).TrimStart('\', '/')
	$h = (Get-FileHash $f.FullName -Algorithm SHA1).Hash
	$new[$rel] = $h
	$dst = Join-Path $Dir $rel
	if (Test-Path $dst) {
		$cur = (Get-FileHash $dst -Algorithm SHA1).Hash
		if ($cur -eq $h) { continue }
		if (-not ($old.ContainsKey($rel) -and $old[$rel] -eq $cur)) {
			Copy-Item $f.FullName "$dst.new" -Force; $kept += $rel; continue
		}
	} else { New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null }
	Copy-Item $f.FullName $dst -Force; $copied++
}
$new | ConvertTo-Json | Set-Content $manPath -Encoding utf8
Copy-Item (Join-Path $src 'VERSION') (Join-Path $Dir '.engine-version') -Force
Write-Host "движок: обновлено файлов $copied -> $Dir"
if ($kept) { Write-Host "ИЗМЕНЕНЫ ЧЕЛОВЕКОМ, новая версия рядом как .new (слить вручную): $($kept -join ', ')" -ForegroundColor Yellow }
Set-Location $Dir
if ($Interactive) { & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Dir 'setup.ps1') }
else { & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Dir 'setup.ps1') -Quiet }
