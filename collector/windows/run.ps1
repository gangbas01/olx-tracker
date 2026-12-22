# Цикл фото-бота: оновити репозиторій, запустити бота, після падіння — повтор через 30 с.
$repo = Split-Path (Split-Path $PSScriptRoot)
$err = Join-Path $HOME "olx-photobot.err.log"
$env:PYTHONUTF8 = "1"
# rembg (заміна фону) є не для кожної версії Python: беремо ту, де він стоїть, інакше звичайний py
$pyv = @()
foreach ($v in "3.13", "3.12") { py "-$v" -c "import rembg" 2>$null; if ($LASTEXITCODE -eq 0) { $pyv = @("-$v"); break } }
while ($true) {
  # lowSpeed: якщо зв'язок завис, git зупиняється за 60 с, і бот усе одно стартує (на попередній версії)
  git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 -C $repo pull -q --ff-only 2>&1 | Out-Null
  # свій лог бот пише сам у %USERPROFILE%\olx-photobot.log; сюди — лише аварійні помилки
  py @pyv (Join-Path $repo "collector\photobot.py") 2>> $err | Out-Null
  Start-Sleep 30
}
