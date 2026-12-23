#!/usr/bin/env python3
"""Inline three.js + assets.js + game.js into single-file offline builds.
Old dist files are never overwritten: bump VERSION for a new build."""
import pathlib, hashlib

ROOT = pathlib.Path(__file__).parent
VERSION = "0.5.2"

def inline(page, out_name):
    html = (ROOT / "www" / page).read_text()
    for src in ["lib/three.min.js", "assets.js", "game.js", "program.js", "launch.js", "moon.js", "bgm.js"]:
        tag = f'<script src="{src}"></script>'
        if tag in html:
            code = (ROOT / "www" / src).read_text()
            html = html.replace(tag, "<script>\n" + code + "\n</script>")
    assert 'src="' not in html.split("<body>")[1], f"external ref left in {page}"
    out = ROOT / "dist" / out_name
    out.write_text(html)
    print(out.name, len(html), "bytes  md5",
          hashlib.md5(html.encode()).hexdigest())

inline("index.html", f"Rocketery3D-v{VERSION}.html")
inline("gallery.html", "Rocketery3D-AssetGallery.html")
