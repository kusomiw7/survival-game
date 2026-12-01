# Emberwild v5 real-browser playtest (Playwright, headless Chromium).
# Plays the real game with real keyboard input through the Night 3 Ashstorm.
# Phases are anchored to ABSOLUTE time since the start click, because the
# game clock runs in real time (a day is 96s): Night 1 starts ~48s after
# the click, Night 2 ~144s, Night 3 (the storm) ~240s. Fixed durations drift;
# absolute anchors do not.
# Usage: ~/workspace/tools/cloakbrowser/.venv/bin/python test/playtest-v5.py
import subprocess
import sys
import time
from playwright.sync_api import sync_playwright

ROOT = "/home/hatch/workspace/makefun/survival-game-v5"
URL = "http://127.0.0.1:8080/"
OUT = "test/playtest-v5"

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
        t0 = time.time()

        def until(t):
            return t0 + t

        def spiral_gather_until(t_end):
            page.keyboard.down("e")
            dirs = ["d", "s", "a", "w"]
            i = 0
            while time.time() < until(t_end):
                k = dirs[i % 4]
                page.keyboard.down(k)
                page.wait_for_timeout(1500)
                page.keyboard.up(k)
                i += 1
            page.keyboard.up("e")

        def fight_until(t_end):
            page.keyboard.down("e")
            while time.time() < until(t_end):
                page.keyboard.press("f")
                page.keyboard.press("x")
                page.wait_for_timeout(4000)
            page.keyboard.up("e")

        # Day 1: gather, wall, reinforce, cook, stoke.
        spiral_gather_until(28)
        page.keyboard.press("2")
        page.wait_for_timeout(300)
        page.keyboard.press("z")
        page.wait_for_timeout(300)
        page.keyboard.press("c")
        page.wait_for_timeout(300)
        page.keyboard.press("x")
        page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}-day1.png")
        # Night 1: fight to near dawn.
        fight_until(80)
        page.screenshot(path=f"{OUT}-dawn2.png")
        # Day 2: gather, wall, reinforce.
        spiral_gather_until(108)
        page.keyboard.press("2")
        page.wait_for_timeout(300)
        page.keyboard.press("z")
        page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}-day2.png")
        # Night 2: fight to near dawn (the Ashfang arrives).
        fight_until(175)
        page.screenshot(path=f"{OUT}-night2.png")
        # Day 3: gather; press B at several points (the shelter builds whenever
        # the player passes within 78px of a campfire).
        spiral_gather_until(195)
        page.keyboard.press("b")
        page.wait_for_timeout(300)
        spiral_gather_until(205)
        page.keyboard.down("d")
        page.keyboard.down("w")
        page.wait_for_timeout(500)
        page.keyboard.up("d")
        page.keyboard.up("w")
        page.keyboard.press("b")
        page.wait_for_timeout(300)
        page.keyboard.press("b")
        page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}-day3.png")
        # Night 3: the Ashstorm (240-260s). Shot 8s into the storm, then to dawn.
        fight_until(248)
        page.screenshot(path=f"{OUT}-night3-storm.png")
        fight_until(272)
        page.screenshot(path=f"{OUT}-night3-dawn.png")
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
