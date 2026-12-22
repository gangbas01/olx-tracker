#!/usr/bin/env python3
"""Зберегти результат збору OLX у трекер (для комп'ютера з Windows).

Сам пошук іде у вашому звичайному браузері: на www.olx.ua натискаєте закладку «Збір OLX»
(collector/bookmarklet.txt), вона завантажує файл olx-found.json у «Завантаження».
Напряму, без браузера, OLX тепер відповідає 403, тож інакше ніяк.

Фото-бот (photobot.py) сам помічає цей файл і викликає save():
  1. оновлює робочу копію (~/olx-tracker) до origin/main;
  2. python collector/merge.py — нові оголошення в items.json, зняті з OLX позначає;
  3. commit + push items.json у main (трекер оновиться за хвилину-дві), з повтором, якщо main змінився;
  4. node collector/deals.mjs — вигідні знахідки окремими повідомленнями (якщо є Node.js).
Продавцям нічого не пише.

Так само olx-sent.json від закладки «Черга OLX» → save_sent(): позначки «Надіслано» в replies.json.

Вручну: py collector/collect_run.py шлях\\до\\olx-found.json  (або olx-sent.json)
"""
import json, os, pathlib, shutil, subprocess, sys, tempfile, time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from gitrun import run_git  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATTERN = "olx-found*.json"  # Chrome може дописати « (1)»
SENT_PATTERN = "olx-sent*.json"  # закладка «Черга OLX» (collector/send_queue.js)


def _run(cmd, timeout=300):
    r = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=timeout)
    return r.returncode, (r.stdout or "") + (r.stderr or "")


class NetError(RuntimeError):
    """Немає зв'язку з GitHub: файл збору цілий, варто повторити пізніше."""


def git(*args, timeout=180):
    r = run_git(args, ROOT, timeout)
    return r.returncode, r.stdout + r.stderr


def sync_main():
    """Робоча копія = точно origin/main. Локальних правок тут бути не повинно (це копія для бота)."""
    code, out = git("fetch", "-q", "origin", "main")
    if code:
        raise NetError("git fetch: " + out.strip()[:200])
    git("checkout", "-q", "main")
    code, out = git("reset", "-q", "--hard", "origin/main")
    if code:
        raise RuntimeError("git reset: " + out.strip()[:200])


def download_dirs():
    """Куди браузер кладе файли: OLX_DOWNLOADS з ~/.olx-env, папка «Завантаження» Windows, ~/Downloads."""
    dirs = [os.environ.get("OLX_DOWNLOADS", "")]
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as k:
            dirs.append(os.path.expandvars(winreg.QueryValueEx(k, "{374DE290-123F-4565-9164-39C4925E467B}")[0]))
    except Exception:
        pass
    dirs.append(str(pathlib.Path.home() / "Downloads"))
    out = []
    for d in dirs:
        if d and pathlib.Path(d).is_dir() and pathlib.Path(d).resolve() not in out:
            out.append(pathlib.Path(d).resolve())
    return out


def pending(pattern=PATTERN):
    """Файли збору (або відправки, pattern=SENT_PATTERN) в «Завантаженнях», найстаріший першим."""
    files = []
    for d in download_dirs():
        try:
            files += d.glob(pattern)
        except OSError:
            pass
    return sorted(files, key=lambda p: p.stat().st_mtime)


def save_sent(path):
    """Закладка «Черга OLX» написала продавцям → у replies.json ці оголошення стають «sent»,
    трекер сам переводить їх зі «Запит у черзі» у «Чекаємо» (= «Надіслано»), час — справжній час відправки.
    Наявні відповіді продавців (yes/no/reply) не перезаписуються. Повертає dict: sent, skipped, failed."""
    data = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    sent = [s for s in data.get("sent", []) if isinstance(s, dict) and s.get("id")]
    res = {"sent": len(sent), "skipped": len(data.get("skipped", [])), "failed": len(data.get("failed", []))}
    if not sent:
        return res
    for attempt in range(3):
        sync_main()
        p = ROOT / "replies.json"
        rp = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"items": {}}
        items = rp.setdefault("items", {})
        for s in sent:
            cur = items.get(str(s["id"]))
            if cur and cur.get("st") != "sent":
                continue
            items[str(s["id"])] = {"st": "sent", "msg": "", "at": int(s.get("at") or time.time() * 1000)}
        p.write_text(json.dumps(rp, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        if not git("diff", "--quiet", "--", "replies.json")[0]:
            return res
        git("add", "replies.json")
        code, out = git("-c", "user.name=olx-pc", "-c", "user.email=olx-pc@users.noreply.github.com",
                        "commit", "-q", "-m", f"Черга OLX: надіслано {len(sent)}")
        if code:
            raise RuntimeError("git commit: " + out.strip()[:200])
        code, out = git("push", "-q", "origin", "HEAD:main", timeout=300)
        if not code:
            return res
        time.sleep(5)
    sync_main()
    raise NetError("не вдалося зберегти на GitHub (git push): " + out.strip()[:200])


def save(path):
    """Зливає файл збору в items.json і пушить. Повертає dict: new, line, found."""
    data = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    n_found = len(data.get("items", [])) if isinstance(data, dict) else len(data)
    if n_found == 0:
        raise RuntimeError("у файлі збору 0 оголошень — схоже, OLX не відповів. Спробуйте ще раз")
    keep = pathlib.Path(tempfile.gettempdir()) / "olx-found-merge.json"
    shutil.copyfile(path, keep)

    old_ids, line, pushed, out = None, "", False, ""
    for attempt in range(3):
        sync_main()  # на 2-й і 3-й спробі — свіже після чужого пушу, зливаємо заново
        if old_ids is None:
            old_ids = [i["id"] for i in json.loads((ROOT / "items.json").read_text(encoding="utf-8"))]
        code, out = _run([sys.executable, str(ROOT / "collector" / "merge.py"), str(keep)])
        if code:
            raise RuntimeError("merge.py: " + out.strip()[-300:])
        line = out.strip().splitlines()[0]
        if not git("diff", "--quiet", "--", "items.json")[0]:
            pushed = True  # нічого нового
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
        raise NetError("не вдалося зберегти на GitHub (git push): " + out.strip()[:200])

    new = 0
    try:
        new = int(line.split(":")[1].split(",")[0])
    except Exception:
        pass
    if new and shutil.which("node"):
        tmp = pathlib.Path(tempfile.gettempdir()) / "olx-old-ids.json"
        tmp.write_text(json.dumps(old_ids), encoding="utf-8")
        _run(["node", str(ROOT / "collector" / "deals.mjs"), str(tmp)], timeout=600)
    return {"new": new, "line": line, "found": n_found}


if __name__ == "__main__":
    print(save_sent(sys.argv[1]) if "olx-sent" in pathlib.Path(sys.argv[1]).name else save(sys.argv[1]))
