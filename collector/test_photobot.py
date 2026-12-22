"""Перевірка надійності фото-бота без справжнього Telegram і GitHub.

    python -m unittest discover -s collector -p "test_*.py"

Telegram підміняється функцією, GitHub — локальним репозиторієм у тимчасовій папці.
"""
import io, json, os, pathlib, subprocess, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from unittest import mock

TMP = pathlib.Path(tempfile.mkdtemp(prefix="olx-test-"))
os.environ.update(HOME=str(TMP), USERPROFILE=str(TMP), TG_TOKEN="t", TG_CHAT="1", GEMINI_API_KEY="",
                  PHOTO_MODEL_AUTO="0", PHOTO_REPO_URL=str(TMP / "remote.git"), PHOTO_DIR=str(TMP / "photos"))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import collect_run, olx_queue, photobot as pb  # noqa: E402

from PIL import Image  # noqa: E402


def jpg():
    b = io.BytesIO()
    Image.new("RGB", (60, 80), (120, 130, 140)).save(b, "JPEG")
    return b.getvalue()


class Net:
    """Підміна urlopen: down=True — зв'язку немає."""
    def __init__(self):
        self.down, self.calls = False, []

    def __call__(self, req, timeout=None):
        url = req if isinstance(req, str) else req.full_url
        self.calls.append(url.rsplit("/", 1)[-1])
        if self.down:
            raise ConnectionResetError(10054, "reset")
        if "/file/bot" in url:
            return io.BytesIO(jpg())
        res = {"file_path": "a.jpg"} if url.endswith("getFile") else {"message_id": 7}
        return io.BytesIO(json.dumps({"ok": True, "result": res}).encode())


def photo(mid, album="A", uid=None):
    return {"update_id": uid or mid, "message": {"message_id": mid, "chat": {"id": 1}, "media_group_id": album,
                                                "photo": [{"file_id": f"f{mid}"}]}}


class Base(unittest.TestCase):
    def setUp(self):
        self.net = Net()
        for p in (mock.patch.object(urllib.request, "urlopen", self.net), mock.patch.object(pb.time, "sleep"),
                  mock.patch.object(pb, "LOG_FILE", TMP / "log.txt")):
            p.start()
            self.addCleanup(p.stop)
        pb.NET_FAIL["ts"] = 0
        pb.shutil.rmtree(pb.OUTBOX, ignore_errors=True)
        pb.shutil.rmtree(pb.PHOTO_DIR, ignore_errors=True)
        pb.shutil.rmtree(TMP / "remote.git", ignore_errors=True)
        subprocess.run(["git", "init", "-q", "--bare", str(TMP / "remote.git")], check=True)
        pb.PENDING_JOBS.unlink(missing_ok=True)
        pb.AWAIT.clear()
        while not pb.WORK.empty():
            pb.WORK.get()


class Telegram(Base):
    def test_album_survives_outage(self):
        """18.12, 23:08: sendMediaGroup обірвався (10054) — альбом має прийти, коли зв'язок з'явиться."""
        self.net.down = True
        pb.tg("sendMediaGroup", {"chat_id": "1", "media": "[]"}, {"f0": ("0.jpg", b"AAA"), "f1": ("1.jpg", b"BBB")})
        self.assertEqual(self.net.calls.count("sendMediaGroup"), 3)
        self.assertEqual(len(pb.outbox_waiting()), 1)
        pb.outbox_flush()
        self.assertEqual(len(pb.outbox_waiting()), 1, "зв'язку ще немає — лишається в черзі")
        self.net.down = False
        with mock.patch.object(pb, "_tg_once", wraps=pb._tg_once) as once:
            pb.outbox_flush()
        self.assertEqual(once.call_args[0][2], {"f0": ("0.jpg", b"AAA"), "f1": ("1.jpg", b"BBB")})
        self.assertEqual(pb.outbox_waiting(), [])

    def test_refused_message_is_not_repeated(self):
        err = urllib.error.HTTPError("u", 400, "bad", {}, io.BytesIO(b"{}"))
        with mock.patch.object(urllib.request, "urlopen", side_effect=err) as u:
            pb.say("x")
        self.assertEqual(u.call_count, 1)
        self.assertEqual(pb.outbox_waiting(), [])

    def test_progress_note_is_not_kept(self):
        self.net.down = True
        pb.say_now("Обробляю…")
        self.assertEqual(pb.outbox_waiting(), [])


class Loop(Base):
    def run_loop(self, polls):
        """Прогнати головний цикл на заданих відповідях getUpdates (None — збій зв'язку)."""
        class Stop(BaseException):
            pass
        real, clock, it = pb.tg, [time.time()], iter(polls)

        def tg(method, *a, **k):
            if method != "getUpdates":
                return real(method, *a, **k)
            clock[0] += 10  # кожне опитування триває 10 с
            try:
                return next(it)
            except StopIteration:
                raise Stop
        with mock.patch.object(pb, "tg", tg), mock.patch.object(pb.time, "time", lambda: clock[0]), \
                mock.patch.object(pb, "worker"), mock.patch.object(pb, "publisher"), \
                mock.patch.object(olx_queue, "serve"), mock.patch.object(pb, "check_downloads"):
            self.assertRaises(Stop, pb.main)
        jobs = pb.WORK._load()
        return [[p["file_id"] for p in j["photos"]] for j in jobs if "photos" in j]

    def test_album_is_not_split_by_outage(self):
        pb.GROUPS_FILE.unlink(missing_ok=True)
        self.assertEqual(self.run_loop([[photo(1), photo(2)], None, None, [photo(3)], []]), [["f1", "f2", "f3"]])

    def test_album_survives_restart(self):
        pb.GROUPS_FILE.unlink(missing_ok=True)
        with mock.patch.object(pb, "group_sec", return_value=60):
            self.assertEqual(self.run_loop([[photo(1), photo(2)]]), [])
        # те саме оновлення Telegram віддає ще раз, бо бот не встиг його підтвердити
        self.assertEqual(self.run_loop([[photo(2), photo(3)], []]), [["f1", "f2", "f3"]])

    def test_bad_update_does_not_stop_bot(self):
        pb.GROUPS_FILE.unlink(missing_ok=True)
        cb = {"update_id": 5, "callback_query": {"id": "c", "from": {"id": 1}, "data": "del:x"}}
        with mock.patch.object(pb, "delete_item", side_effect=RuntimeError("git push")):
            self.assertEqual(self.run_loop([[cb, photo(6)], []]), [["f6"]])


class Store(Base):
    def setUp(self):
        super().setUp()
        pb.repo_init()

    def add(self, did):
        (pb.PHOTO_DIR / did).mkdir()
        (pb.PHOTO_DIR / did / "1o.jpg").write_bytes(b"x")
        db = pb.load_db()
        db["items"].insert(0, {"id": did, "created": time.strftime("%Y-%m-%d"), "photos": []})
        pb.save_db(db)

    def test_corrupt_db_is_restored(self):
        self.add("p1")
        pb.publish_now()
        (pb.PHOTO_DIR / "drafts.json").write_bytes(b"\0" * 50)
        pb.expire()
        self.assertEqual([i["id"] for i in pb.load_db()["items"]], ["p1"])
        self.assertTrue((pb.PHOTO_DIR / "p1" / "1o.jpg").exists())

    def test_corrupt_db_without_commit_stops_instead_of_wiping(self):
        (pb.PHOTO_DIR / "drafts.json").write_text("{")
        self.assertRaises(RuntimeError, pb.load_db)

    def test_expire_keeps_item_in_progress(self):
        (pb.PHOTO_DIR / "pbusy").mkdir()
        (pb.PHOTO_DIR / "pold").mkdir()
        pb.ACTIVE.add("pbusy")
        self.addCleanup(pb.ACTIVE.clear)
        pb.expire()
        self.assertTrue((pb.PHOTO_DIR / "pbusy").exists())
        self.assertFalse((pb.PHOTO_DIR / "pold").exists())

    def test_failed_clone_does_not_create_empty_branch(self):
        pb.shutil.rmtree(pb.PHOTO_DIR)
        with mock.patch.object(pb, "REPO_URL", str(TMP / "nowhere.git")):
            self.assertRaises(RuntimeError, pb.repo_init)
        self.assertFalse((pb.PHOTO_DIR / ".git").exists())

    def test_unpublished(self):
        pb.publish_now()
        self.assertFalse(pb.unpublished())
        self.add("p2")
        self.assertTrue(pb.unpublished())

    def test_handle_group_end_to_end(self):
        pb.handle_group({"photos": [{"file_id": "f1", "keep": None}], "captions": ["куртка M"]})
        it = pb.load_db()["items"][0]
        self.assertEqual((it["size"], it["msg"], len(it["photos"])), ("M", 7, 1))

    def test_no_photos_means_retry_not_loss(self):
        self.net.down = True
        g = {"photos": [{"file_id": "f1", "keep": None}], "captions": []}
        self.assertRaises(pb.RetryLater, pb.handle_group, g)
        self.assertEqual([p.name for p in pb.PHOTO_DIR.glob("p*")], [])
        pb.WORK.put(g)
        job = pb.WORK.get()
        pb.WORK.later(dict(job, _net=1), 999)
        self.assertEqual(pb.WORK._load()[0]["_net"], 1, "після перезапуску задача має лишитися")

    def test_link_is_not_taken_as_size(self):
        self.add("p3")
        pb.AWAIT.update(id="p3", field="size")
        self.assertFalse(pb.on_await_text("https://www.olx.ua/d/uk/obyavlenie/x-IDabc12.html стиль"))
        self.assertNotIn("size", pb.load_db()["items"][0])


class Queue(Base):
    def test_sent_list_kept_until_saved(self):
        olx_queue.PENDING_FILE.unlink(missing_ok=True)
        olx_queue.progress("IDaaaa1", 1)
        with mock.patch.object(collect_run, "save_sent", side_effect=collect_run.NetError("push")):
            pb.flush_sent()
        self.assertEqual([p["id"] for p in olx_queue.pending_sent()], ["IDaaaa1"])

        def save(path):
            olx_queue.progress("IDbbbb2", 2)  # надіслано, поки йде запис
        with mock.patch.object(collect_run, "save_sent", save):
            pb.flush_sent()
        self.assertEqual([p["id"] for p in olx_queue.pending_sent()], ["IDbbbb2"])

    def test_collect_file_waits_for_network(self):
        f = TMP / "olx-found.json"
        f.write_text("{}")
        with mock.patch.object(collect_run, "save", side_effect=collect_run.NetError("fetch")):
            pb.COLLECT_LOCK.acquire()
            pb._save_job(f)
        self.assertTrue(f.exists())
        self.assertEqual(pb._ready([f]), [])

    def test_collect_endpoint_only_for_tracker(self):
        opened = []
        self.addCleanup(setattr, olx_queue, "ON_COLLECT", None)
        olx_queue.ON_COLLECT = lambda: opened.append(1) or True
        with mock.patch.object(olx_queue, "PORT", 0):
            srv = olx_queue.serve(lambda r: None)
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        import http.client

        def get(origin):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
            c.request("GET", "/collect", headers={"Origin": origin} if origin else {})
            r = c.getresponse()
            return r.status, r.read()
        self.assertEqual(get("https://evil.example")[0], 403)
        self.assertEqual(get(None)[0], 403)
        self.assertEqual(opened, [])
        self.assertEqual(get("https://gangbas01.github.io"), (200, b'{"ok": true}'))
        self.assertEqual(opened, [1])


if __name__ == "__main__":
    unittest.main()
