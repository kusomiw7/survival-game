# Emberwild v6 real-browser playtest (Playwright, headless Chromium).
# Plays the real game with real keyboard input through Night 3, attempting a
# Beacon of Dawn victory: build a workbench + beacon on Day 3, light the
# beacon at nightfall (V), keep it stoked (V), fight the siege, survive to
# dawn. Phases are anchored to ABSOLUTE time since the start click, because
# the game clock runs in real time (a day is 96s): Night 1 starts ~48s after
# the click, Night 2 ~144s, Night 3 ~240s, dawn after Night 3 ~280s.
# The pilot is dumb (spiral gather, fight the nearest wolf), so a win is not
# guaranteed: the logic tests prove the mechanic, this proves playability.
# Usage: ~/workspace/tools/cloakbrowser/.venv/bin/python test/playtest-v6.py
import subprocess
import sys
import time
from playwright.sync_api import sync_playwright

ROOT = "/home/hatch/workspace/makefun/survival-game-v6"
URL = "http://127.0.0.1:8080/"
OUT = "test/playtest-v6"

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

        def fight_until(t_end, beacon=False):
            page.keyboard.down("e")
            tick = 0
            while time.time() < until(t_end):
                page.keyboard.press("f")
                page.keyboard.press("x")
                if beacon and tick % 2 == 0:
                    page.keyboard.press("v")
                page.wait_for_timeout(4000)
                tick += 1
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
        # Day 3: gather; build the workbench (3) and the beacon (V) at
        # several points — the bench builds wherever the player stands, and
        # the beacon builds whenever its spot lands within 130px of a bench.
        spiral_gather_until(198)
        page.keyboard.press("3")
        page.wait_for_timeout(300)
        page.keyboard.press("v")
        page.wait_for_timeout(300)
        spiral_gather_until(208)
        page.keyboard.press("3")
        page.wait_for_timeout(300)
        page.keyboard.press("v")
        page.wait_for_timeout(300)
        spiral_gather_until(218)
        page.keyboard.press("v")
        page.wait_for_timeout(300)
        page.keyboard.press("3")
        page.wait_for_timeout(300)
        page.keyboard.press("v")
        page.wait_for_timeout(300)
        spiral_gather_until(232)
        page.keyboard.press("v")
        page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}-day3.png")
        # Night 3: the Ashstorm + the beacon siege (240-280s). V every other
        # 4s tick: lights the beacon at nightfall, stokes it while it burns.
        fight_until(248, beacon=True)
        page.screenshot(path=f"{OUT}-night3-storm.png")
        fight_until(272, beacon=True)
        page.screenshot(path=f"{OUT}-night3-dawn.png")
        page.wait_for_timeout(1000)
        # Past dawn: the victory screen, if the signal completed.
        page.keyboard.press("v")
        page.wait_for_timeout(8000)
        page.screenshot(path=f"{OUT}-victory.png")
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
