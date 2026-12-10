#!/data/data/com.termux/files/usr/bin/bash
# Установка фото-бота на тому ж телефоні, де збирач (спершу виконайте setup.sh).
#    bash ~/olx-tracker/collector/termux/photobot_setup.sh
set -e
cd ~/olx-tracker
git pull --rebase -q || true
pkg install -y python-pillow

touch ~/.olx-env && chmod 600 ~/.olx-env
if ! grep -q '^GEMINI_API_KEY=' ~/.olx-env; then
  echo "Ключ Gemini API для назви, опису й хештегів (aistudio.google.com → Get API key, безкоштовний рівень)."
  echo "Фото ШІ не обробляє — лише світло й фон без ШІ."
  read -r -s -p "Вставте ключ або натисніть Enter, щоб поки без текстів: " key </dev/tty; echo
  [ -n "$key" ] && printf 'GEMINI_API_KEY=%q\n' "$key" >> ~/.olx-env
fi

# Автозапуск після перезавантаження (Termux:Boot)
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/photobot.sh <<BOOT
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
nohup bash \$HOME/olx-tracker/collector/termux/photobot.sh >/dev/null 2>&1 &
BOOT
chmod +x ~/.termux/boot/photobot.sh

pkill -f "collector/photobot.py" 2>/dev/null || true
pkill -f "termux/photobot.sh" 2>/dev/null || true
nohup bash collector/termux/photobot.sh >/dev/null 2>&1 &
sleep 5
tail -3 ~/olx-photobot.log 2>/dev/null || true
echo
echo "Готово. Надішліть боту фото речі. Ключ Gemini додати пізніше: echo 'GEMINI_API_KEY=ключ' >> ~/.olx-env,"
echo "потім: pkill -f collector/photobot.py (бот перезапуститься сам за 30 с)."
