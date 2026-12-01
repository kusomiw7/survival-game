# Emberwild v3 real-browser playtest (Playwright, headless Chromium).
# Plays the real game with real keyboard input: move, gather, build a wall,
# try cooking and refuelling, fight through the first night to day 2.
# Prints console errors (must be zero) and saves 3 screenshots for eyeballing.
# Usage: ~/workspace/tools/cloakbrowser/.venv/bin/python test/playtest-v3.py
import sys
import time
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:8080/"
OUT = "test/playtest"

errors = []
logs = []

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("console", lambda m: (errors.append(m.text) if m.type == "error" else logs.append(m.text)))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.wait_for_selector("#game")
    page.wait_for_timeout(500)
    # Start the game: click the canvas (title screen -> play).
    page.mouse.click(640, 360)
    page.wait_for_timeout(500)

    def hold(key, seconds):
        page.keyboard.down(key)
        page.wait_for_timeout(int(seconds * 1000))
        page.keyboard.up(key)

    def spiral_gather(seconds):
        # Walk a rough square spiral while holding E (gather/attack).
        page.keyboard.down("e")
        t0 = time.time()
        dirs = ["d", "s", "a", "w"]
        i = 0
        while time.time() - t0 < seconds:
            k = dirs[i % 4]
            page.keyboard.down(k)
            page.wait_for_timeout(1500)
            page.keyboard.up(k)
            i += 1
        page.keyboard.up("e")

    # Day: gather for ~25s.
    spiral_gather(25)
    # Try to cook (needs berries + a lit fire nearby) and build a wall.
    page.keyboard.press("c")
    page.wait_for_timeout(300)
    page.keyboard.press("2")
    page.wait_for_timeout(300)
    page.keyboard.press("x")  # stoke the fire (needs wood + a nearby fire)
    page.wait_for_timeout(300)
    page.screenshot(path=f"{OUT}-day.png")
    # Keep gathering until night falls (~30s more), then fight the night:
    # hold E to swing at wolves, tap F to eat berries, X to stoke the fire.
    spiral_gather(20)
    page.keyboard.down("e")
    t0 = time.time()
    while time.time() - t0 < 55:
        page.keyboard.press("f")
        page.keyboard.press("x")
        page.wait_for_timeout(4000)
    page.keyboard.up("e")
    page.screenshot(path=f"{OUT}-night.png")
    # Wait for dawn (day 2) — the day is 96s; we are ~100s in.
    page.wait_for_timeout(8000)
    page.screenshot(path=f"{OUT}-dawn.png")
    page.wait_for_timeout(1000)
    browser.close()

print(f"console errors: {len(errors)}")
for e in errors:
    print(f"  ERROR: {e[:300]}")
print(f"console logs: {len(logs)}")
sys.exit(1 if errors else 0)
