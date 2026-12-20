"""Render the Chrome Web Store promo images from the HTML next to this file.

Usage: python render.py
Needs Python Playwright with Chromium (`pip install playwright && playwright install chromium`).
Writes promo-tile-440x280.png and marquee-1400x560.png next to this script.
"""
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
JOBS = [
    ("promo-tile.html", "promo-tile-440x280.png", 440, 280),
    ("marquee.html", "marquee-1400x560.png", 1400, 560),
]

with sync_playwright() as p:
    browser = p.chromium.launch()
    for html, png, w, h in JOBS:
        page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
        page.goto((HERE / html).as_uri())
        page.wait_for_load_state("networkidle")
        page.screenshot(path=str(HERE / png), clip={"x": 0, "y": 0, "width": w, "height": h})
        page.close()
        print(f"wrote {png} ({w}x{h})")
    browser.close()
