"""Vaultchart as a desktop app: its own window, its own taskbar/dock icon, no terminal.

Usage (from the repo root):
  scripts/py -m scripts.charts.app              open Vaultchart in its own window
  scripts/py -m scripts.charts.app --install    add a Vaultchart shortcut (Windows: Desktop + Start menu;
                                                macOS: ~/Applications/Vaultchart.app), then open it
  scripts/py -m scripts.charts.app --dev        dev mode: Vite hot reload, edits to web/src show at once

On open it rebuilds the frontend (npm run build) if anything in web/ changed since the last build, so the
window always shows your latest edits; if the build fails it keeps the last good build.

How it works: it starts the Vaultchart server on 127.0.0.1 (or reuses one already running) and opens the
page in Edge/Chrome "app mode" with a separate browser profile, so the window has no tabs or address bar and
lives apart from your normal browser. Closing the window stops the server this launcher started.
Needs no extra Python packages; needs Edge, Chrome, Brave or Chromium installed.
"""
import argparse
import os
import shutil
import struct
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB = Path(__file__).parent / "web"                # the React source; `npm run build` writes ../dist
DIST_INDEX = Path(__file__).parent / "dist" / "index.html"
DEV_PORT = 5173                                    # Vite dev server (web/vite.config.ts)
QUIET = {"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}
HOME = Path.home() / ".vaultchart"                 # app profile + generated icon, outside the repo
PROFILE = HOME / "browser-profile"
ICON_SVG = Path(__file__).parent / "dist" / "icon.svg"
ICON_ICO = HOME / "vaultchart.ico"
PORT = 8765

BROWSERS = {
    "win32": [r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
              r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
              r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
              r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
              r"%LocalAppData%\Google\Chrome\Application\chrome.exe",
              r"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"],
    "darwin": ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
               "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
               "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
               "/Applications/Chromium.app/Contents/MacOS/Chromium"],
}
LINUX = ["google-chrome", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"]


def find_browser():
    for raw in BROWSERS.get(sys.platform, []):
        path = os.path.expandvars(raw)
        if os.path.isfile(path):
            return path
    return next((shutil.which(name) for name in LINUX if shutil.which(name)), None)


def running(port):
    """True if a Vaultchart server already answers on this port."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=1.5) as r:
            return b"Vaultchart" in r.read(4096)
    except OSError:
        return False


def npm():
    return shutil.which("npm")


def stale():
    """True if any frontend source file is newer than the last build (or there is no build)."""
    if not DIST_INDEX.exists():
        return True
    built = DIST_INDEX.stat().st_mtime
    sources = [WEB / "index.html", WEB / "vite.config.ts", WEB / "tsconfig.json", WEB / "package.json", WEB / "package-lock.json"]
    sources += [p for d in ("src", "public") for p in (WEB / d).rglob("*") if p.is_file()]
    return any(p.exists() and p.stat().st_mtime > built for p in sources)


def update_packages():
    """Install the frontend's packages when there are none, or the lock file has changed since they were installed.
    An update uses `npm install --no-save`: unlike `npm ci` it keeps the working packages when a download fails."""
    lock, installed = WEB / "package-lock.json", WEB / "node_modules" / ".package-lock.json"
    if installed.exists() and (not lock.exists() or lock.stat().st_mtime <= installed.stat().st_mtime):
        return
    command = ["install", "--no-save"] if installed.exists() else ["ci"]
    if subprocess.run([npm(), *command], cwd=WEB, **QUIET).returncode:
        print("The frontend's packages could not be installed (is there a connection?). Going on with what is there.", flush=True)


def rebuild():
    """Rebuild dist/ when the source changed. On failure keep the last build and say why (in the log)."""
    if not stale():
        return
    if not npm():
        print("Frontend changed but npm is not installed; showing the last build.", flush=True)
        return
    update_packages()
    print("Frontend changed: rebuilding...", flush=True)
    done = subprocess.run([npm(), "run", "build"], cwd=WEB, capture_output=True, text=True, **QUIET)
    if done.returncode:
        (HOME / "last-build-error.txt").write_text(done.stdout + done.stderr, encoding="utf-8")
        print(f"Build failed; showing the last build. Details: {HOME / 'last-build-error.txt'}", flush=True)


def vite_running():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{DEV_PORT}/", timeout=1.5) as r:
            return b"/@vite/client" in r.read(4096)
    except OSError:
        return False


def start_vite():
    """Start the Vite dev server (hot reload) unless one is running. Returns its process, or None if reused."""
    if vite_running():
        return None
    if not npm():
        sys.exit("Dev mode needs Node.js and npm.")
    update_packages()
    proc = subprocess.Popen([npm(), "run", "dev"], cwd=WEB, **QUIET)
    for _ in range(60):
        if vite_running():
            return proc
        time.sleep(0.5)
    proc.terminate()
    sys.exit(f"The Vite dev server did not start on port {DEV_PORT}.")


def start_server(port):
    """Start the Vaultchart server in this process. Returns the server, or None if the port is taken."""
    from .__main__ import Handler, Server, sync_beside_prices
    try:
        server = Server(("127.0.0.1", port), Handler)
    except OSError:
        return None
    threading.Thread(target=sync_beside_prices, daemon=True).start()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def make_ico(browser):
    """Render dist/icon.svg to a 256px PNG with the headless browser and wrap it in an .ico (no Pillow needed)."""
    if ICON_ICO.exists() or not browser or not ICON_SVG.exists():
        return ICON_ICO if ICON_ICO.exists() else None
    HOME.mkdir(parents=True, exist_ok=True)
    png, page = HOME / "icon-256.png", HOME / "icon.html"
    page.write_text(f'<html style="margin:0;background:transparent"><body style="margin:0;overflow:hidden">'
                    f'<img src="{ICON_SVG.as_uri()}" style="display:block;width:256px;height:256px"></body></html>')
    subprocess.run([browser, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    "--default-background-color=00000000", "--window-size=256,256",
                    f"--user-data-dir={HOME / 'render-profile'}", f"--screenshot={png}", page.as_uri()],
                   capture_output=True, timeout=60)
    page.unlink(missing_ok=True)
    if not png.exists():
        return None
    data = png.read_bytes()
    ICON_ICO.write_bytes(struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(data), 22) + data)
    return ICON_ICO


def install(browser):
    if sys.platform == "win32":
        pythonw = Path(sys.executable).with_name("pythonw.exe")
        exe = pythonw if pythonw.exists() else Path(sys.executable)
        icon = make_ico(browser)
        targets = [Path(os.environ["USERPROFILE"]) / "Desktop",
                   Path(os.environ["APPDATA"]) / "Microsoft" / "Windows" / "Start Menu" / "Programs"]
        for folder in targets:
            lnk = folder / "Vaultchart.lnk"
            ps = (f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut('{lnk}');"
                  f"$s.TargetPath='{exe}';$s.Arguments='-X utf8 -m scripts.charts.app';"
                  f"$s.WorkingDirectory='{ROOT}';$s.Description='Vaultchart';"
                  + (f"$s.IconLocation='{icon},0';" if icon else "") + "$s.Save()")
            subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
            print(f"Shortcut: {lnk}")
    elif sys.platform == "darwin":
        app = Path.home() / "Applications" / "Vaultchart.app" / "Contents"
        (app / "MacOS").mkdir(parents=True, exist_ok=True)
        (app / "Info.plist").write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>'
            "<key>CFBundleName</key><string>Vaultchart</string>"
            "<key>CFBundleExecutable</key><string>Vaultchart</string>"
            "<key>CFBundleIdentifier</key><string>local.vaultchart</string>"
            "<key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n")
        run = app / "MacOS" / "Vaultchart"
        run.write_text(f'#!/bin/sh\ncd "{ROOT}" && exec "{sys.executable}" -X utf8 -m scripts.charts.app\n')
        run.chmod(0o755)
        print(f"App: {app.parent}")
    else:
        print("Shortcut install is for Windows and macOS; on Linux run: scripts/py -m scripts.charts.app")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--install", action="store_true", help="add a desktop/Start menu shortcut, then open")
    parser.add_argument("--dev", action="store_true", help="open the Vite dev server: edits to web/src show at once")
    args = parser.parse_args()
    os.chdir(ROOT)
    HOME.mkdir(parents=True, exist_ok=True)
    browser = find_browser()
    if args.install:
        install(browser)
    if not args.dev:
        rebuild()                                    # pick up frontend edits made since the last build

    server = None if running(args.port) else start_server(args.port)
    if server is None and not running(args.port):
        sys.exit(f"Port {args.port} is in use by something that is not Vaultchart. Try --port 8770.")
    vite = start_vite() if args.dev else None        # Vite forwards /api to the server above
    url = f"http://127.0.0.1:{DEV_PORT if args.dev else args.port}/"

    if not browser:                                  # no Chromium browser: fall back to a normal tab
        webbrowser.open(url)
        if server:
            print(f"Vaultchart running at {url}  (Ctrl+C to stop)")
            threading.Event().wait()
        return
    PROFILE.mkdir(parents=True, exist_ok=True)
    window = subprocess.Popen([browser, f"--app={url}", f"--user-data-dir={PROFILE}", "--window-size=1480,920",
                               "--no-first-run", "--no-default-browser-check"])
    window.wait()                                    # the window closed: stop the servers we started
    if vite:
        vite.terminate()
    if server:
        server.shutdown()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
