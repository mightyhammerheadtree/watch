"""Publish the S3 build (svg/ after cdn-offload) to every bucket in a backends.json profile.

Assets go up before the pages that load them, unchanged files are skipped, and
only files that no retained release references are deleted.
Run: python3 scripts/publish-s3.py [--profile s3] [--buckets a,b] [--root svg]
"""

import argparse
import gzip
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent.parent
PREFIX = ".breeze-releases/"
IMMUTABLE = "public, max-age=31536000, immutable"
REVALIDATE = "no-cache"
ENTRIES = ("index.html", "index.svg", "blox/index.html", "blox/index.svg")
KEEP_RELEASES = 3
KEEP_AGE = timedelta(hours=48)
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".txt": "text/plain; charset=utf-8",
    ".wasm": "application/wasm",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".zip": "application/zip",
}
COMPRESSIBLE = {".html", ".svg", ".js", ".mjs", ".css", ".json", ".txt", ".wasm", ".ttf", ".otf"}


def cache_policy(path):
    return IMMUTABLE if path.startswith("assets/app/") else REVALIDATE


def content_type(path):
    return TYPES.get(PurePosixPath(path).suffix.lower(), "application/octet-stream")


def build_release(root, release_id, now):
    files = []
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError(f"refusing to publish a symlink: {path}")
        if not path.is_file():
            continue
        rel = path.relative_to(root).as_posix()
        if rel.startswith(PREFIX):
            raise ValueError(f"{rel} uses the reserved {PREFIX} prefix")
        files.append({"path": rel, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "cacheControl": cache_policy(rel)})
    if not any(item["path"] == "index.html" for item in files):
        raise ValueError(f"{root} has no index.html")
    return {"id": release_id, "createdAt": now.isoformat(), "files": files}


def retention(releases, now):
    ordered = sorted(releases, key=lambda r: r["createdAt"], reverse=True)
    keep, discard = [], []
    for index, release in enumerate(ordered):
        age = now - datetime.fromisoformat(release["createdAt"])
        (keep if index < KEEP_RELEASES or age < KEEP_AGE else discard).append(release)
    protected = {item["path"] for release in keep for item in release["files"]}
    stale = {item["path"] for release in discard for item in release["files"]} - protected
    return keep, discard, sorted(stale)


def encode(path, body):
    if PurePosixPath(path).suffix.lower() in COMPRESSIBLE:
        return gzip.compress(body, compresslevel=9, mtime=0), "gzip"
    return body, None


class S3Bucket:
    def __init__(self, name):
        import boto3

        self.name = name
        self.client = boto3.client("s3")

    def releases(self):
        pages = self.client.get_paginator("list_objects_v2").paginate(Bucket=self.name, Prefix=PREFIX)
        keys = [obj["Key"] for page in pages for obj in page.get("Contents", []) if obj["Key"].endswith(".json")]
        return [json.loads(self.client.get_object(Bucket=self.name, Key=key)["Body"].read()) for key in keys]

    def put(self, key, body, cache, mime, encoding=None):
        options = {"Bucket": self.name, "Key": key, "Body": body, "CacheControl": cache, "ContentType": mime}
        if encoding:
            options["ContentEncoding"] = encoding
        self.client.put_object(**options)

    def delete(self, keys):
        for start in range(0, len(keys), 1000):
            batch = [{"Key": key} for key in keys[start : start + 1000]]
            self.client.delete_objects(Bucket=self.name, Delete={"Objects": batch, "Quiet": True})


def publish(bucket, root, release, now, force=False):
    previous = [old for old in bucket.releases() if old.get("id") != release["id"]]
    known = {(item["path"], item["sha256"], item["cacheControl"]) for old in previous for item in old["files"]}
    pending = [item for item in release["files"] if force or (item["path"], item["sha256"], item["cacheControl"]) not in known]

    def upload(item):
        body, encoding = encode(item["path"], (root / item["path"]).read_bytes())
        bucket.put(item["path"], body, item["cacheControl"], content_type(item["path"]), encoding)

    assets = [item for item in pending if item["path"] not in ENTRIES]
    entries = sorted((item for item in pending if item["path"] in ENTRIES), key=lambda item: item["path"] == "index.html")
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(upload, assets))
    for item in entries:
        upload(item)
    bucket.put(f"{PREFIX}{release['id']}.json", json.dumps(release).encode(), "no-store", "application/json")

    _, discard, stale = retention(previous + [release], now)
    bucket.delete(stale + [f"{PREFIX}{old['id']}.json" for old in discard])
    return {"uploaded": len(pending), "skipped": len(release["files"]) - len(pending), "deleted": len(stale)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", default="s3")
    parser.add_argument("--buckets", help="comma-separated; defaults to the profile's buckets in backends.json")
    parser.add_argument("--root", type=Path, default=ROOT / "svg")
    parser.add_argument("--release", help="release id; defaults to the time and the index.html digest")
    parser.add_argument("--force", action="store_true", help="upload every file, even ones already in the bucket")
    args = parser.parse_args()

    if args.buckets:
        names = [name.strip() for name in args.buckets.split(",") if name.strip()]
    else:
        profile = json.loads((ROOT / "backends.json").read_text())["backends"].get(args.profile) or {}
        names = profile.get("buckets") or []
    if not names:
        raise SystemExit(f'no buckets: pass --buckets or list them under "{args.profile}" in backends.json')

    root = args.root.resolve()
    now = datetime.now(timezone.utc)
    digest = hashlib.sha256((root / "index.html").read_bytes()).hexdigest()[:10]
    release = build_release(root, args.release or f"{now.strftime('%Y%m%dT%H%M%SZ')}-{digest}", now)
    for name in names:
        result = publish(S3Bucket(name), root, release, now, args.force)
        print(f"[publish-s3] {name}: {result['uploaded']} uploaded, {result['skipped']} unchanged, {result['deleted']} removed")
        print(f"             https://{name}.s3.amazonaws.com/index.html")


if __name__ == "__main__":
    main()
