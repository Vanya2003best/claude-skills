# Установка монтажёра и скилла math-reel на новый компьютер (Windows 10/11).
# Запуск из папки проекта:  powershell -ExecutionPolicy Bypass -File setup.ps1
# Скрипт можно запускать повторно: что уже стоит — пропускает.
param([switch]$Quiet, [switch]$Modal)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Say($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "   OK  $t" -ForegroundColor Green }
function Warn($t) { Write-Host "   !!  $t" -ForegroundColor Yellow }
function Refresh-Path {
	$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Has($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Need($cmd, $id, $name) {
	if (Has $cmd) { Ok "$name уже есть"; return }
	if (-not (Has 'winget')) { throw "Нет $name и нет winget. Поставь $name вручную и запусти скрипт снова." }
	Write-Host "   ставлю $name (winget $id)…"
	winget install --id $id -e --accept-source-agreements --accept-package-agreements | Out-Host
	Refresh-Path
	if (-not (Has $cmd)) { throw "$name установлен, но команда '$cmd' не видна. Закрой окно, открой новое и запусти скрипт снова." }
	Ok "$name поставлен"
}

Say '1/6 Программы'
Need 'git' 'Git.Git' 'Git'
Need 'node' 'OpenJS.NodeJS.LTS' 'Node.js'
Need 'ffmpeg' 'Gyan.FFmpeg' 'ffmpeg'
function Find-Py {
	foreach ($v in '3.12', '3.13', '3.11') {
		if (Has 'py') { cmd /c "py -$v -c ""import sys"" >nul 2>nul"; if ($LASTEXITCODE -eq 0) { return @('py', "-$v") } }
	}
	if (Has 'python') {
		$m = cmd /c "python -c ""import sys;print(sys.version_info[1] if sys.version_info[0]==3 else 0)"" 2>nul"
		if ($LASTEXITCODE -eq 0 -and [int]$m -ge 11) { return @('python') }
	}
	return $null
}
$p = @(Find-Py)
if ($p.Count -eq 0) {
	if (-not (Has 'winget')) { throw 'Нужен Python 3.11+ (лучше 3.12). Поставь его с python.org и запусти скрипт снова.' }
	Write-Host '   ставлю Python 3.12 (winget Python.Python.3.12)…'
	winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements | Out-Host
	Refresh-Path
	$p = @(Find-Py)
	if ($p.Count -eq 0) { throw 'Python 3.12 поставлен, но не виден. Закрой окно, открой новое и запусти скрипт снова.' }
}
$pyExe = $p[0]; $pyArgs = @($p | Select-Object -Skip 1)
$ver = & $pyExe @pyArgs -c "import sys;print('%d.%d'%sys.version_info[:2])"
Ok "Python $ver"

Say '2/6 Python-окружение (.venv)'
if (-not (Test-Path '.venv\Scripts\python.exe')) { & $pyExe @pyArgs -m venv .venv }
& .venv\Scripts\python -m pip install -q --upgrade pip
& .venv\Scripts\python -m pip install -q -r requirements.txt
Ok 'modal установлен'

Say '3/6 Node-пакеты и браузер для Remotion'
npm ci --no-audit --no-fund
npx remotion browser ensure
Ok 'Remotion готов'

Say '4/6 Ключ Fish Audio (озвучка)'
if (-not (Test-Path '.env')) { Copy-Item '.env.example' '.env' }
$envText = Get-Content '.env' -Raw
if ($envText -notmatch 'FISH_API_KEY=\S' -and $Quiet) {
	Warn 'НЕТ КЛЮЧА FISH: запусти setup.ps1 сам в терминале (без -Quiet) или впиши ключ в .env (FISH_API_KEY=)'
} elseif ($envText -notmatch 'FISH_API_KEY=\S') {
	Write-Host '   Зайди на https://fish.audio → войди → API Keys → создай ключ и вставь сюда.'
	$key = Read-Host '   FISH_API_KEY'
	if ($key) {
		$envText = $envText -replace 'FISH_API_KEY=.*', "FISH_API_KEY=$($key.Trim())"
		[IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), $envText)
		Ok 'ключ записан в .env'
	} else { Warn 'ключа нет — впиши его в .env позже (строка FISH_API_KEY=)' }
} else { Ok 'ключ уже в .env' }

Say '5/6 Где считать: облако Modal или этот ПК'
if (Test-Path "$env:USERPROFILE\.modal.toml") { Ok 'Modal подключён — распознавание и рендер в облаке' } else {
	$want = $false
	if ($Modal -and -not $Quiet) { $want = $true }   # облако — только по желанию: setup.ps1 -Modal
	if ($want) {
		& .venv\Scripts\modal token new
		if (Test-Path "$env:USERPROFILE\.modal.toml") { Ok 'Modal подключён' } else { Warn 'Modal не подключён — будет считаться на ПК' }
	}
	if (-not (Test-Path "$env:USERPROFILE\.modal.toml")) {
		Write-Host '   ставлю распознавание речи для ПК (faster-whisper, ~300 МБ)…'
		& .venv\Scripts\python -m pip install -q -r requirements-local.txt
		Ok 'всё будет считаться на этом ПК'
	}
}

Say '6/6 Claude Code'
if (Has 'claude') { Ok 'команда claude есть (монтаж составляет план через claude -p)' } else {
	Warn 'команды claude нет. Поставь Claude Code (нужна подписка Claude Pro/Max):'
	Write-Host '       irm https://claude.ai/install.ps1 | iex'
	Write-Host '   потом в новом окне:  claude   (войти) — и запусти этот скрипт ещё раз для проверки.'
}

Say 'Готово'
Write-Host '   Открой эту папку в Claude Code и напиши, например:'
Write-Host '   «сделай ролик по математике: почему люки круглые»' -ForegroundColor White
if (Test-Path "$env:USERPROFILE\.modal.toml") { Write-Host '   Первый рендер в облаке дольше (~5 мин: Modal собирает образ), дальше ~5–10 мин на ролик.' }
else { Write-Host '   Всё считается на этом ПК: рендер ролика ~10–30 мин.' }
