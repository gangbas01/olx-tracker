# Цикл фото-бота: оновити репозиторій, запустити бота, після падіння — повтор через 30 с.
$repo = Split-Path (Split-Path $PSScriptRoot)
$err = Join-Path $HOME "olx-photobot.err.log"
$env:PYTHONUTF8 = "1"
while ($true) {
  git -C $repo pull -q --ff-only 2>&1 | Out-Null
  # свій лог бот пише сам у %USERPROFILE%\olx-photobot.log; сюди — лише аварійні помилки
  py (Join-Path $repo "collector\photobot.py") 2>> $err | Out-Null
  Start-Sleep 30
}
