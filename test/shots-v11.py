# Emberwild v11 screenshot run (Playwright, headless Chromium).
# Serves game/ and captures the four ?shot= scenes from shots.json at
# 1280x720. Each scene is one moment of the SAME genuine seeded replay
# (seed 7, the full-campaign pilot plays from a fresh reset with legitimate
# inputs only — beacon victory at dawn of Day 4, ore expedition to Frost
# Ridge, Ashlord slain on Night 5, full victory at dawn of Day 6) — no
# injected resources, no staged wolves. The v11 scenes show the new
# systems: the drink scene stops mid-drink at the pond (thirst bar in the
# HUD), the sleep scene stops with the pilot asleep under the shelter roof
# (fatigue and morale in the HUD), the night scene on a wolf windup/strike.
# Saves each scene's replay record (seed, steps, action log, final state)
# to test/shots-v11.json so the shots are reproducible. (test/replay-v11.json
# stays the 7-seed full-campaign reference from replay-v11.mjs — the v9
# pattern overwrote it with the shot records, losing the 7-seed proof.)
# Usage: ~/workspace/tools/cloakbrowser/.venv/bin/python test/shots-v11.py
import json
import os
import subprocess
import sys
import time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8080
SHOTS = json.load(open(os.path.join(ROOT, "shots.json")))

server = subprocess.Popen(
    ["node", "serve.ts", "--port", str(PORT)],
    cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)
time.sleep(1.5)
errors = []
records = {}
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda m: (errors.append(m.text) if m.type == "error" else None))
        page.on("pageerror", lambda e: errors.append(str(e)))
        for shot in SHOTS:
            page.goto(f"http://127.0.0.1:{PORT}/{shot['query']}")
            page.wait_for_function("window.__emberwildReady === true", timeout=30000)
            page.wait_for_timeout(400)
            out = os.path.join(ROOT, "screenshots", shot["name"])
            page.screenshot(path=out)
            size = os.path.getsize(out)
            rec = page.evaluate("window.__emberwildReplay")
            records[shot["name"]] = rec
            beacon = rec.get("beacon") if rec else None
            print(f"{shot['name']}: {size} bytes {'OK' if size <= 256 * 1024 else 'TOO BIG'}"
                  f" | steps={rec['steps']} ({rec['seconds']}s) victory={rec['victory']} fullVictory={rec.get('fullVictory')} gameOver={rec['gameOver']}"
                  f" day={rec['day']} hp={rec['player']['hp']} axe={rec['player'].get('axeTier')} armor={rec['player'].get('armorTier')}"
                  f" ore={rec['player'].get('oreGathered')} slain={rec['player']['wolvesSlain']}"
                  f" bossTtk={rec.get('bossTtk')} beacon={beacon}")
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=5)

with open(os.path.join(ROOT, "test", "shots-v11.json"), "w") as f:
    json.dump(records, f, indent=2)
print("shot records saved to test/shots-v11.json")
print(f"console errors: {len(errors)}")
for e in errors:
    print(f"  ERROR: {e[:300]}")
sys.exit(1 if errors else 0)
