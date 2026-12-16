# Фото-бот на комп'ютері Windows. Запуск (PowerShell, без прав адміністратора):
#   irm https://raw.githubusercontent.com/gangbas01/olx-tracker/main/collector/windows/setup.ps1 -OutFile $env:TEMP\olx-setup.ps1; powershell -ExecutionPolicy Bypass -File $env:TEMP\olx-setup.ps1
# Ставить: репозиторій у %USERPROFILE%\olx-tracker, Node.js (збір OLX), Pillow, ключі в %USERPROFILE%\.olx-env,
# автозапуск бота при вході у Windows (Планувальник завдань, прихованим вікном). Лог: %USERPROFILE%\olx-photobot.log
$ErrorActionPreference = "Stop"
$env:PYTHONUTF8 = "1"
$repo = Join-Path $HOME "olx-tracker"
$envFile = Join-Path $HOME ".olx-env"

function Need($cmd, $winget, $name) {
  if (Get-Command $cmd -ErrorAction SilentlyContinue) { return }
  Write-Host "Немає $name — встановлюю через winget…"
  winget install -e --id $winget --accept-source-agreements
  Write-Host "`n$name встановлено. Закрийте PowerShell, відкрийте знову й запустіть цю команду ще раз." -ForegroundColor Yellow
  exit 1
}
Need git "Git.Git" "Git"
Need py "Python.Python.3.12" "Python"
Need node "OpenJS.NodeJS.LTS" "Node.js"  # для збору OLX за кнопкою в трекері

if (Test-Path (Join-Path $repo ".git")) { git -C $repo pull -q --ff-only }
else { git clone -q https://github.com/gangbas01/olx-tracker.git $repo }
py -m pip install -q --user --upgrade pillow

function Plain($s) { [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
$lines = @(); if (Test-Path $envFile) { $lines = @(Get-Content $envFile) }
if (-not ($lines -match '^TG_TOKEN=')) {
  $t = Plain (Read-Host "Токен бота Telegram (від @BotFather; не показується)" -AsSecureString)
  $lines += "TG_TOKEN=$t"
}
if (-not ($lines -match '^GEMINI_API_KEY=')) {
  Write-Host "Ключ Gemini — для назви, опису й хештегів (aistudio.google.com -> Get API key). Фото ШІ не обробляє."
  $k = Plain (Read-Host "Ключ Gemini (Enter — поки без текстів; не показується)" -AsSecureString)
  if ($k) { $lines += "GEMINI_API_KEY=$k" }
}
Set-Content -Path $envFile -Value $lines -Encoding UTF8

Write-Host "Перевіряю доступ до GitHub (може відкритися вікно входу GitHub — увійдіть)…"
py (Join-Path $repo "collector\photobot.py") --init
if ($LASTEXITCODE) { throw "Немає доступу до GitHub — бот не зможе зберігати фото" }

$run = Join-Path $repo "collector\windows\run.ps1"
$act = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$run`""
$trg = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "OLX photobot" -Action $act -Trigger $trg -Settings $set -Force | Out-Null
Stop-ScheduledTask -TaskName "OLX photobot" -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName "OLX photobot"
Start-Sleep 8
Get-Content (Join-Path $HOME "olx-photobot.log") -Tail 3 -ErrorAction SilentlyContinue
Write-Host "`nГотово. Бот працює, поки комп'ютер увімкнений (і сам запускається при вході у Windows)." -ForegroundColor Green
Write-Host "Надішліть боту фото з телефона. Зупинити: Stop-ScheduledTask 'OLX photobot'."
