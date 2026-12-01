# Emberwild v4 real-browser playtest (Playwright, headless Chromium).
# Plays the real game with real keyboard input: gather day 1, build a wall,
# press Z to reinforce it, cook, stoke, fight through night 1, and keep
# playing into night 2 to meet the Ashfang. Prints console errors (must be
# zero) and saves screenshots for eyeballing.
# Usage: ~/workspace/tools/cloakbrowser/.venv/bin/python test/playtest-v4.py
import subprocess
import sys
import time
from playwright.sync_api import sync_playwright

ROOT = "/home/hatch/workspace/makefun/survival-game-v4"
URL = "http://127.0.0.1:8080/"
OUT = "test/playtest-v4"

server = subprocess.Popen(
    ["node", "serve.ts", "--port", "8080"],
    cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)
time.sleep(1.5)
errors = []
logs = []
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda m: (errors.append(m.text) if m.type == "error" else logs.append(m.text)))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(URL)
        page.wait_for_selector("#game")
        page.wait_for_timeout(500)
        page.mouse.click(640, 360)
        page.wait_for_timeout(500)

        def spiral_gather(seconds):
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

        # Day 1: gather ~30s, then build a wall and try to reinforce it (Z).
        spiral_gather(30)
        page.keyboard.press("2")
        page.wait_for_timeout(300)
        page.keyboard.press("z")
        page.wait_for_timeout(300)
        page.keyboard.press("c")
        page.wait_for_timeout(300)
        page.keyboard.press("x")
        page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}-day1.png")
        # Night 1: fight (hold E, tap F/X). ~40s to dawn.
        spiral_gather(15)
        page.keyboard.down("e")
        t0 = time.time()
        while time.time() - t0 < 40:
            page.keyboard.press("f")
            page.keyboard.press("x")
            page.wait_for_timeout(4000)
        page.keyboard.up("e")
        page.screenshot(path=f"{OUT}-dawn2.png")
        # Day 2: gather again, then night 2 — the Ashfang arrives.
        spiral_gather(25)
        page.keyboard.press("2")
        page.wait_for_timeout(300)
        page.keyboard.press("z")
        page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}-day2.png")
        spiral_gather(15)
        page.keyboard.down("e")
        t0 = time.time()
        while time.time() - t0 < 45:
            page.keyboard.press("f")
            page.keyboard.press("x")
            page.wait_for_timeout(4000)
        page.keyboard.up("e")
        page.screenshot(path=f"{OUT}-night2.png")
        page.wait_for_timeout(1000)
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=5)

print(f"console errors: {len(errors)}")
for e in errors:
    print(f"  ERROR: {e[:300]}")
print(f"console logs: {len(logs)}")
sys.exit(1 if errors else 0)
