import gzip
import importlib.util
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location("publish_s3", Path(__file__).with_name("publish-s3.py"))
publish_s3 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publish_s3)


class FakeBucket:
    def __init__(self):
        self.objects = {}
        self.order = []

    def releases(self):
        return [json.loads(body) for key, (body, *_rest) in self.objects.items() if key.startswith(publish_s3.PREFIX)]

    def put(self, key, body, cache, mime, encoding=None):
        self.objects[key] = (body, cache, mime, encoding)
        self.order.append(key)

    def delete(self, keys):
        for key in keys:
            self.objects.pop(key, None)


def tree(files):
    root = Path(tempfile.mkdtemp())
    for rel, body in files.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes(body)
    return root


class PublishTest(unittest.TestCase):
    def test_policies_and_types(self):
        self.assertEqual(publish_s3.cache_policy("assets/app/index-abc.js"), publish_s3.IMMUTABLE)
        self.assertEqual(publish_s3.cache_policy("index.html"), publish_s3.REVALIDATE)
        self.assertEqual(publish_s3.content_type("x/y.mjs"), "text/javascript; charset=utf-8")
        self.assertEqual(publish_s3.content_type("x/y.woff2"), "font/woff2")
        self.assertEqual(publish_s3.content_type("x/y.unknown"), "application/octet-stream")

    def test_assets_before_pages_and_text_is_gzipped(self):
        root = tree({"index.html": b"<html>", "index.svg": b"<svg/>", "assets/app/a.js": b"0;", "assets/img/a.png": b"png"})
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        bucket = FakeBucket()
        result = publish_s3.publish(bucket, root, publish_s3.build_release(root, "r1", now), now)
        self.assertEqual(result, {"uploaded": 4, "skipped": 0, "deleted": 0})
        files = [key for key in bucket.order if not key.startswith(publish_s3.PREFIX)]
        self.assertEqual(files[-2:], ["index.svg", "index.html"])
        self.assertTrue(bucket.order[-1].startswith(publish_s3.PREFIX))
        body, cache, mime, encoding = bucket.objects["assets/app/a.js"]
        self.assertEqual((gzip.decompress(body), cache, encoding), (b"0;", publish_s3.IMMUTABLE, "gzip"))
        self.assertEqual(bucket.objects["assets/img/a.png"][3], None)

    def test_unchanged_files_are_skipped(self):
        root = tree({"index.html": b"<html>", "assets/img/a.png": b"png"})
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        bucket = FakeBucket()
        publish_s3.publish(bucket, root, publish_s3.build_release(root, "r1", now), now)
        (root / "index.html").write_bytes(b"<html>2")
        later = now + timedelta(minutes=5)
        bucket.order.clear()
        result = publish_s3.publish(bucket, root, publish_s3.build_release(root, "r2", later), later)
        self.assertEqual(result["skipped"], 1)
        self.assertNotIn("assets/img/a.png", bucket.order)

    def test_old_files_go_once_no_retained_release_needs_them(self):
        bucket = FakeBucket()
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        for n in range(5):
            root = tree({"index.html": f"<html>{n}".encode(), f"runtime{n}/sw.js": b"0;", "assets/img/a.png": b"png"})
            when = start + timedelta(days=3 * n)
            publish_s3.publish(bucket, root, publish_s3.build_release(root, f"r{n}", when), when)
        self.assertNotIn("runtime0/sw.js", bucket.objects)
        self.assertNotIn("runtime1/sw.js", bucket.objects)
        for n in (2, 3, 4):
            self.assertIn(f"runtime{n}/sw.js", bucket.objects)
        self.assertIn("assets/img/a.png", bucket.objects)
        self.assertEqual(sorted(r["id"] for r in bucket.releases()), ["r2", "r3", "r4"])

    def test_recent_releases_survive_even_past_the_count(self):
        now = datetime(2026, 1, 10, tzinfo=timezone.utc)
        releases = [
            {"id": f"r{n}", "createdAt": (now - timedelta(hours=n)).isoformat(), "files": [{"path": f"f{n}"}]} for n in range(6)
        ]
        keep, discard, stale = publish_s3.retention(releases, now)
        self.assertEqual(len(keep), 6)
        self.assertEqual(stale, [])

    def test_build_release_rejects_reserved_paths(self):
        root = tree({"index.html": b"x", ".breeze-releases/x.json": b"{}"})
        with self.assertRaises(ValueError):
            publish_s3.build_release(root, "r", datetime.now(timezone.utc))


if __name__ == "__main__":
    unittest.main()
