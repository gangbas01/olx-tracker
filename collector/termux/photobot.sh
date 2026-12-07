#!/data/data/com.termux/files/usr/bin/bash
# Фото-бот на телефоні: працює постійно, після падіння перезапускається через 30 с.
# Запускає Termux:Boot (див. photobot_setup.sh). Лог: ~/olx-photobot.log
cd "$HOME/olx-tracker" || exit 1
[ -f "$HOME/.olx-env" ] && set -a && . "$HOME/.olx-env" && set +a
pgrep -f "collector/photobot.py" >/dev/null && { echo "фото-бот уже працює"; exit 0; }
while true; do
  python3 collector/photobot.py >> "$HOME/olx-photobot.log" 2>&1
  sleep 30
done
