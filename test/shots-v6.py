# Emberwild v6 screenshot run (Playwright, headless Chromium).
# Serves game/ and captures the four ?shot= scenes from shots.json at
# 1280x720, the same frames the entry ships. Prints sizes (must be <=256 KiB).
# Usage: ~/workspace/tools/cloakbrowser/.venv/bin/python test/shots-v6.py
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
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda m: (errors.append(m.text) if m.type == "error" else None))
        page.on("pageerror", lambda e: errors.append(str(e)))
        for shot in SHOTS:
            page.goto(f"http://127.0.0.1:{PORT}/{shot['query']}")
            page.wait_for_function("window.__emberwildReady === true", timeout=15000)
            page.wait_for_timeout(400)
            out = os.path.join(ROOT, "screenshots", shot["name"])
            page.screenshot(path=out)
            size = os.path.getsize(out)
            print(f"{shot['name']}: {size} bytes {'OK' if size <= 256 * 1024 else 'TOO BIG'}")
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=5)

print(f"console errors: {len(errors)}")
for e in errors:
    print(f"  ERROR: {e[:300]}")
sys.exit(1 if errors else 0)
