"""Startet den Angriffsglobus auf dem eigenen Rechner, ohne Docker, und öffnet ihn im Browser.

  Windows         Doppelklick, oder:  .venv\\Scripts\\pythonw.exe start.pyw
  Linux, macOS    .venv/bin/python start.pyw

Erreichbar ist er nur von diesem Rechner aus. War rund 5 Minuten lang keine Seite mehr offen, beendet er sich selbst.
Vorher einmal nötig: die Pakete (pip install -r requirements.txt) und die Ortsdaten (python werkzeug/ortsdaten_laden.py).

Neben dieser Datei:
  ortsdaten/      Ort und Netz zu einer IP
  stand/          zuletzt geladene Daten, damit beim nächsten Öffnen sofort etwas zu sehen ist
  geheim/         freiwillig: cloudflare-token.txt mit dem eigenen Token für Cloudflare Radar
  protokoll.txt   Meldungen des letzten Laufs
"""
import asyncio
import http.client
import importlib.util
import os
import sys
import time
import traceback
import webbrowser
from pathlib import Path

HIER = Path(__file__).resolve().parent
PORT = int(os.environ.get("GLOBUS_PORT") or 8096)
SCHLUSS_NACH = 5  # Minuten ohne offene Seite


def laeuft():
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=2)
    try:
        c.request("GET", "/healthz")
        return c.getresponse().read().startswith((b"ok", "abgestürzt".encode()))
    except (OSError, http.client.HTTPException):
        return False
    finally:
        c.close()


def oeffnen():
    webbrowser.open(f"http://127.0.0.1:{PORT}/")


def melden(text):
    """Was schiefging, dorthin, wo man es sieht: ein Doppelklick unter Windows hat kein Fenster für Text"""
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, text, "Angriffsglobus", 0x10 | 0x10000)  # Fehlersymbol, im Vordergrund
    elif sys.__stderr__:
        print(text, file=sys.__stderr__)


def was_fehlt():
    """Was vor dem ersten Start noch zu tun ist, in Worten. Leer = nichts."""
    if pakete := [p for p in ("httpx", "maxminddb", "starlette", "uvicorn") if importlib.util.find_spec(p) is None]:
        return f"Es fehlen Pakete: {', '.join(pakete)}.\n\nSo kommen sie dazu:\npip install --require-hashes -r requirements.txt"
    from quellen import ORTSDATEN
    if not all(Path(os.environ["GEO_ORDNER"], name).is_file() for name in ORTSDATEN):
        return "Es fehlen die Ortsdaten.\n\nSo kommen sie dazu:\npython werkzeug/ortsdaten_laden.py"
    return ""


class Zaehler:
    """Die offene Seite fragt laufend nach neuen Daten. Kommt eine Minute lang nichts mehr, schaut niemand mehr zu."""

    def __init__(self, app):
        self.app, self.anfragen = app, 0

    async def __call__(self, scope, receive, send):
        self.anfragen += scope["type"] == "http"
        await self.app(scope, receive, send)


async def betreiben():
    import uvicorn
    from app import app

    zaehler = Zaehler(app)
    server = uvicorn.Server(uvicorn.Config(zaehler, host="127.0.0.1", port=PORT, access_log=False, server_header=False))
    lauf = asyncio.create_task(server.serve())
    while not server.started:
        if lauf.done():
            raise RuntimeError("Der Server ist nicht gestartet.")
        await asyncio.sleep(0.05)
    oeffnen()
    vorher = leer = 0
    while leer < SCHLUSS_NACH and not lauf.done():
        await asyncio.wait([lauf], timeout=60)
        leer = leer + 1 if zaehler.anfragen == vorher else 0
        vorher = zaehler.anfragen
    server.should_exit = True
    await lauf


def main():
    if laeuft():
        return oeffnen()
    sys.stdout = sys.stderr = open(HIER / "protokoll.txt", "w", encoding="utf-8", buffering=1)
    sys.path.insert(0, str(HIER))
    for name, wert in {"GEO_ORDNER": HIER / "ortsdaten", "ABLAGE": HIER / "stand",
                       "CLOUDFLARE_TOKEN_DATEI": HIER / "geheim/cloudflare-token.txt"}.items():
        os.environ.setdefault(name, str(wert))
    try:
        if fehlt := was_fehlt():
            print(fehlt)
            melden(fehlt)
            return 1
        asyncio.run(betreiben())
    except (Exception, SystemExit):
        traceback.print_exc()
        time.sleep(2)
        if laeuft():  # zweimal kurz nacheinander gestartet: Der erste hat gewonnen
            return oeffnen()
        melden(f"Der Angriffsglobus konnte nicht starten.\n\nWarum, steht am Ende dieser Datei:\n{HIER / 'protokoll.txt'}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
