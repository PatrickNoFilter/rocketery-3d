#!/usr/bin/env python3
"""Build the in-app update bundle: dist/Rocketery3D-www-v<version>.zip
(www/ contents at zip root) + dist/update-manifest.json (version, zip
release-download URL, sha256, size). Attach both to the GitHub Release;
the Android shell downloads the manifest, verifies the zip SHA-256,
swaps the bundle and reloads — no APK reinstall for game updates.
Version comes from www/version.json (keep in sync with APP_VERSION)."""
import pathlib, hashlib, json, zipfile

ROOT = pathlib.Path(__file__).parent
VERSION = json.loads((ROOT / "www" / "version.json").read_text())["version"]
FILES = ["index.html", "game.js", "program.js", "launch.js", "assets.js",
         "version.json", "moon.js", "bgm.js", "lib/three.min.js"]

zip_name = f"Rocketery3D-www-v{VERSION}.zip"
zip_path = ROOT / "dist" / zip_name
zip_path.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for rel in FILES:
        info = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        z.writestr(info, (ROOT / "www" / rel).read_bytes())

data = zip_path.read_bytes()
manifest = {
    "version": VERSION,
    "zipUrl": ("https://github.com/PatrickNoFilter/rocketery-3d/releases/"
               f"download/v{VERSION}/{zip_name}"),
    "sha256": hashlib.sha256(data).hexdigest(),
    "size": len(data),
}
manifest_path = ROOT / "dist" / "update-manifest.json"
manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
print(zip_name, len(data), "bytes  sha256", manifest["sha256"])
print("update-manifest.json", manifest_path.stat().st_size, "bytes")
