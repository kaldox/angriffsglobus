"""Öffnet die Vorführung in einem echten Browser und prüft, ob die Seite lebt: Zahlen da, 3D da, keine Fehler in der Konsole.

Aufruf:  python tests/seite_im_browser.py [Chrome oder Chromium]      (Standard: google-chrome)
Läuft in der CI. Sonst nur bei Bedarf, darum gehört es nicht zu den Tests von pytest.
"""
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HAUPTORDNER = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(HAUPTORDNER), str(HAUPTORDNER / "werkzeug")]

import uvicorn

import beispiel

FEHLER = re.compile(r"CONSOLE.*(Uncaught|Error|Refused|Failed|violates|abgestürzt)", re.I)


def oeffnen(programm, adresse):
    """(fertige Seite, Meldungen des Browsers). Die Zeit im Browser läuft schneller als die echte, er wartet also nicht wirklich so lange."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profil:
        befehl = [programm, "--headless=new", f"--user-data-dir={profil}", "--no-first-run", "--disable-background-networking", "--disable-sync",
                  "--window-size=1600,900", "--enable-unsafe-swiftshader", "--enable-logging=stderr", "--virtual-time-budget=10000",
                  *(["--no-sandbox"] if os.environ.get("CI") else []), "--dump-dom", adresse]
        lauf = subprocess.run(befehl, capture_output=True, timeout=150)
    return lauf.stdout.decode("utf-8", "replace"), lauf.stderr.decode("utf-8", "replace")


def pruefen(seite, meldungen):
    return {
        "Hinweis «Beispieldaten» steht da": seite.count("<mark>Beispieldaten</mark>") == 2,
        "Zahl der Angreifer steht da": bool(re.search(r'id="gesamt"><strong>\d{2}\D\d{3}<', seite)),
        "Länderliste ist gefüllt": 'data-key="US"' in seite,
        "3D läuft (WebGL 2)": bool(re.search(r'id="kein3d"[^>]*\bhidden\b', seite)),
        "keine Fehler in der Konsole": not FEHLER.search(meldungen),
    }


def main(programm="google-chrome"):
    server = uvicorn.Server(uvicorn.Config(beispiel.app, host="127.0.0.1", port=0, access_log=False, log_level="warning"))
    faden = threading.Thread(target=server.run, daemon=True)
    faden.start()
    while not server.started:
        if not faden.is_alive():
            return "Der Server ist nicht gestartet"
        time.sleep(.05)
    seite, meldungen = oeffnen(programm, f"http://127.0.0.1:{server.servers[0].sockets[0].getsockname()[1]}/")
    server.should_exit = True
    faden.join(10)
    ergebnis = pruefen(seite, meldungen)
    for was, gut in ergebnis.items():
        print("ok    " if gut else "FEHLT ", was)
    if not all(ergebnis.values()):
        print("\n".join(z for z in meldungen.splitlines() if "CONSOLE" in z)[:4000] or meldungen[-2000:])
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:2]))
