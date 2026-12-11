#!/usr/bin/env python3
"""Збір OLX на комп'ютері: той самий ланцюжок, що collector/termux/run.sh, але для Windows.

Запускає фото-бот (photobot.py) за кнопкою «Запустити збір» у мініапі або командою /collect:
  1. оновлює репозиторій (~/olx-tracker) до останнього main;
  2. node collector/collect_server.mjs — пошук по OLX з домашнього інтернету (з серверів OLX дає 403);
  3. python collector/merge.py — нові оголошення в items.json, зняті з OLX позначає;
  4. commit + push items.json у main (трекер оновиться за хвилину-дві);
  5. node collector/deals.mjs — вигідні знахідки окремими повідомленнями.
Продавцям нічого не пише.

Вручну: py collector/collect_run.py   (результат друкує, у Telegram шле лише deals.mjs)
"""
import datetime, json, os, pathlib, subprocess, sys, tempfile, time

ROOT = pathlib.Path(__file__).resolve().parent.parent
GONE_DAY = pathlib.Path.home() / ".olx-gone-day"
TIMEOUT = 1500  # 25 хв на сам пошук


def _run(cmd, timeout=300, env=None):
    r = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=timeout, env=env)
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def git(*args, timeout=180):
    return _run(["git", *args], timeout=timeout)


def sync_main():
    """Робоча копія = точно origin/main. Локальних правок тут бути не повинно (це копія для бота)."""
    code, out = git("fetch", "-q", "origin", "main")
    if code:
        raise RuntimeError("git fetch: " + out.strip()[:200])
    git("checkout", "-q", "main")
    code, out = git("reset", "-q", "--hard", "origin/main")
    if code:
        raise RuntimeError("git reset: " + out.strip()[:200])


def merge(found):
    code, out = _run([sys.executable, str(ROOT / "collector" / "merge.py"), str(found)])
    if code:
        raise RuntimeError("merge.py: " + out.strip()[-300:])
    return out.strip()


def run(progress=lambda s: None):
    """Повний збір. Повертає dict: new, line (перший рядок merge.py), found, errors, pushed."""
    node = "node"
    if subprocess.run([node, "--version"], capture_output=True).returncode:
        raise RuntimeError("не встановлено Node.js (запустіть collector/windows/setup.ps1 ще раз)")
    sync_main()
    today = datetime.date.today().isoformat()
    check_gone = "0" if (GONE_DAY.exists() and GONE_DAY.read_text().strip() == today) else "1"
    env = dict(os.environ, CHECK_GONE=check_gone)
    progress("шукаю на OLX…")
    found_path = ROOT / "found.json"
    found_path.unlink(missing_ok=True)
    code, out = _run([node, str(ROOT / "collector" / "collect_server.mjs")], timeout=TIMEOUT, env=env)
    try:
        found = json.loads(found_path.read_text(encoding="utf-8"))
    except Exception:
        found = {"items": [], "gone": []}
    n_found = len(found.get("items", []))
    if code or n_found == 0:
        found_path.unlink(missing_ok=True)
        raise RuntimeError(f"збір зламався (знайдено {n_found}): " + out.strip()[:300])
    if check_gone == "1":
        GONE_DAY.write_text(today)
    errors = [l for l in out.splitlines()[1:] if l.strip()]
    keep = pathlib.Path(tempfile.gettempdir()) / "olx-found.json"
    keep.write_text(json.dumps(found, ensure_ascii=False), encoding="utf-8")
    found_path.unlink(missing_ok=True)

    progress("зберігаю в трекер…")
    old_ids = None
    line, pushed = "", False
    for attempt in range(3):
        if attempt:
            sync_main()  # хтось встиг запушити — беремо свіже і зливаємо заново
        if old_ids is None:
            items = json.loads((ROOT / "items.json").read_text(encoding="utf-8"))
            old_ids = [i["id"] for i in items]
        line = merge(keep).splitlines()[0]
        if not git("diff", "--quiet", "--", "items.json")[0]:
            pushed = True  # нічого не змінилось
            break
        git("add", "items.json")
        code, out = git("-c", "user.name=olx-pc", "-c", "user.email=olx-pc@users.noreply.github.com",
                        "commit", "-q", "-m", f"Збір OLX (комп'ютер): {line}")
        if code:
            raise RuntimeError("git commit: " + out.strip()[:200])
        code, out = git("push", "-q", "origin", "HEAD:main", timeout=300)
        if not code:
            pushed = True
            break
        time.sleep(5)
    if not pushed:
        sync_main()
        raise RuntimeError("зібрано, але не вдалося зберегти на GitHub (git push): " + out.strip()[:200])

    new = 0
    try:
        new = int(line.split(":")[1].split(",")[0])
    except Exception:
        pass
    if new:
        tmp = pathlib.Path(tempfile.gettempdir()) / "olx-old-ids.json"
        tmp.write_text(json.dumps(old_ids), encoding="utf-8")
        _run([node, str(ROOT / "collector" / "deals.mjs"), str(tmp)], timeout=600)
    return {"new": new, "line": line, "found": n_found, "errors": errors[:5]}


if __name__ == "__main__":
    print(run(progress=print))
