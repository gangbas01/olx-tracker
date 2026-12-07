#!/data/data/com.termux/files/usr/bin/bash
# Збір на телефоні (Termux) 5 разів на день: 9, 12, 15, 18, 21 год. Запускає cron, див. setup.sh.
# Після кожного збору — окремі повідомлення в Telegram про вигідні знахідки (collector/deals.mjs).
# Домашній інтернет телефону — OLX відповідає так само, як у браузері.
set -u
cd "$HOME/olx-tracker" || exit 1
[ -f "$HOME/.olx-env" ] && . "$HOME/.olx-env"
export TG_TOKEN="${TG_TOKEN:-}"
N="python3 collector/notify.py"

# Випадкова пауза до 20 хв, щоб збір не йшов щоразу в ту саму секунду
[ "${1:-}" = "now" ] || sleep $((RANDOM % 1200))

# Зняті з OLX перевіряємо лише при першому зборі за день (це сотні запитів)
today=$(date +%F)
if [ "$(cat "$HOME/.olx-gone-day" 2>/dev/null)" = "$today" ]; then export CHECK_GONE=0; else export CHECK_GONE=1; fi

git pull --rebase -q || { $N "Збір OLX: не вдалося оновити репозиторій (git pull)"; exit 1; }

out=$(timeout 900 node collector/collect_server.mjs 2>&1); code=$?
[ $code -eq 0 ] && [ "$CHECK_GONE" = "1" ] && echo "$today" > "$HOME/.olx-gone-day"
echo "$out"
found=$(python3 -c "import json;print(len(json.load(open('found.json'))['items']))" 2>/dev/null || echo 0)
if [ $code -ne 0 ] || [ "$found" -eq 0 ]; then
  $N "Збір OLX зламався: знайдено $found. $(echo "$out" | head -3)"
  rm -f found.json
  exit 1
fi

python3 -c "import json;json.dump([i['id'] for i in json.load(open('items.json'))],open('.old_ids.json','w'))"
merged=$(python3 collector/merge.py found.json)
echo "$merged"
rm -f found.json

if ! git diff --quiet -- items.json; then
  git add items.json
  git commit -q -m "Збір OLX (телефон): $(echo "$merged" | head -1)"
  git push -q || $N "Збір OLX: зібрано, але не вдалося зберегти на GitHub (git push)"
fi
# Вигідні знахідки — окремими повідомленнями з фото
node collector/deals.mjs .old_ids.json || true
# Загальний підсумок — лише якщо є нові (щоб 5 зборів на день не спамили)
new=$(echo "$merged" | head -1 | sed -n 's/^нових: \([0-9]*\).*/\1/p')
[ "${new:-0}" -gt 0 ] && $N "Збір OLX: $(echo "$merged" | head -1)" --new .old_ids.json
rm -f .old_ids.json
