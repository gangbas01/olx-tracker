#!/data/data/com.termux/files/usr/bin/bash
# Установка щоденного збору на старому Android-телефоні.
# 1) Встановіть Termux і Termux:Boot з F-Droid (не з Google Play — там застаріла версія).
# 2) Відкрийте Termux і вставте:
#    curl -fsSL https://raw.githubusercontent.com/gangbas01/olx-tracker/main/collector/termux/setup.sh | bash
set -e
pkg update -y
pkg install -y nodejs python git openssh cronie termux-api

# Ключ для запису в репозиторій (лише цей репозиторій)
mkdir -p ~/.ssh
[ -f ~/.ssh/olx_deploy ] || ssh-keygen -t ed25519 -N "" -f ~/.ssh/olx_deploy -C "olx-phone"
cat > ~/.ssh/config <<CFG
Host github.com
  IdentityFile ~/.ssh/olx_deploy
  StrictHostKeyChecking accept-new
CFG
echo
echo "=== Додайте цей ключ на GitHub: репозиторій olx-tracker → Settings → Deploy keys → Add deploy key,"
echo "=== поставте галочку «Allow write access»:"
cat ~/.ssh/olx_deploy.pub
echo
read -r -p "Коли додали — натисніть Enter " _ </dev/tty

[ -d ~/olx-tracker ] || git clone git@github.com:gangbas01/olx-tracker.git ~/olx-tracker
cd ~/olx-tracker
git config user.name "olx-phone"
git config user.email "olx-phone@users.noreply.github.com"

if [ ! -f ~/.olx-env ]; then
  read -r -s -p "Токен бота Telegram (від @BotFather, не показується): " tok </dev/tty; echo
  printf 'TG_TOKEN=%q\n' "$tok" > ~/.olx-env
  chmod 600 ~/.olx-env
fi

# 5 разів на день: 9, 12, 15, 18, 21 год (+ випадкова пауза до 20 хв у run.sh)
( crontab -l 2>/dev/null | grep -v olx-tracker; echo "0 9,12,15,18,21 * * * bash \$HOME/olx-tracker/collector/termux/run.sh >> \$HOME/olx-collect.log 2>&1" ) | crontab -

# Автозапуск після перезавантаження телефону (потрібен Termux:Boot)
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/olx.sh <<BOOT
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
crond
BOOT
chmod +x ~/.termux/boot/olx.sh
termux-wake-lock
pgrep crond >/dev/null || crond

echo
echo "Пробний збір зараз (1–3 хв)…"
bash collector/termux/run.sh now
echo
echo "Готово. Збір 5 разів на день, вигідні знахідки приходять у Telegram одразу. Лог: ~/olx-collect.log"
