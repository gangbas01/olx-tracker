"""Запуск git, який не може зависнути назавжди.

Коли інтернет рветься посеред git push/pull, git без обмежень чекає нескінченно, а разом із ним і бот.
Тут два запобіжники:
  * http.lowSpeedLimit/Time — git сам кидає з'єднання, якщо 60 с майже нічого не передається;
  * timeout — якщо й це не допомогло, процес зупиняється.
Вивід іде у тимчасові файли, а не в канали: на Windows після зупинки git його дочірній процес
(git-remote-https) тримає канал відкритим, і читання з нього теж зависло б.
"""
import subprocess, tempfile

NET = ["-c", "http.lowSpeedLimit=1000", "-c", "http.lowSpeedTime=60"]


def run_git(args, cwd=None, timeout=300):
    """Повертає CompletedProcess з текстовими stdout/stderr; код 124 — не вклався в timeout."""
    cmd = ["git", *NET, *(["-C", str(cwd)] if cwd else []), *args]
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=out, stderr=err)
        late = ""
        try:
            code = p.wait(timeout)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
            code, late = 124, f"немає відповіді {timeout} с "
        out.seek(0)
        err.seek(0)
        return subprocess.CompletedProcess(cmd, code, out.read().decode("utf-8", "replace"),
                                           late + err.read().decode("utf-8", "replace"))
