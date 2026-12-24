"""Prüft einen laufenden Globus von innen: Seite, eigener Sensor und im Container auch die Rechte.

Aufruf (so macht es die CI):  docker compose exec -T angriffsglobus python - < tests/im_container.py
Der Sensor muss laufen, mit SENSOR_PORTS="2222:ssh,2323:telnet,8081:http". Angegriffen wird nur er, auf diesem Rechner.
"""
import json
import os
import socket
import urllib.request
from pathlib import Path

PORT = os.environ.get("GLOBUS_PORT") or "8096"


def hol(pfad):
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{pfad}", timeout=10) as r:
        return r.read().decode(), {k.lower(): v for k, v in r.headers.items()}


def anklopfen(port, *zeilen):
    """Schickt dem eigenen Sensor ein paar Zeilen und liest, bis er auflegt"""
    with socket.create_connection(("127.0.0.1", port), timeout=20) as s:
        s.sendall(b"".join(zeilen))
        antwort = b""
        while teil := s.recv(4096):
            antwort += teil
    return antwort


# Seite
seite, kopf = hol("/")
assert "<h1>Angriffsglobus</h1>" in seite and "default-src 'none'" in kopf["content-security-policy"] and "server" not in kopf
assert hol("/healthz")[0] == "ok"
assert json.loads(hol("/api/lage")[0])["quellen"]
print("Seite: in Ordnung")

# Eigener Sensor: Er meldet jeden Versuch, aber nie ein Passwort
assert b"401" in anklopfen(8081, b"GET /.env HTTP/1.1\r\nHost: x\r\nAuthorization: Basic Z2VoZWltOmdlaGVpbQ==\r\n\r\n")
assert b"Login incorrect" in anklopfen(2323, b"admin\r\n", b"streng-geheim\r\n")
assert anklopfen(2222, b"SSH-2.0-Probe\r\n").startswith(b"SSH-2.0-")
antwort = hol("/api/strom")[0]
meldungen = [e for e in json.loads(antwort)["strom"] if e[1] == "s"][-3:]
for e in meldungen:
    print("Sensor:", e[13], "|", e[7], "|", e[16])
assert [e[13].split(",")[0] for e in meldungen] == ["Web", "Telnet", "SSH"] and "admin" in meldungen[1][13]
assert "geheim" not in antwort and "Z2Vo" not in antwort

# Rechte
if Path("/.dockerenv").exists():
    assert os.getuid() and os.getgid(), "läuft als root"
    for ordner in ("/app", "/geo", "/geheim", "/etc", "/tmp"):
        try:
            Path(ordner, "probe").write_text("x")
        except OSError:
            continue
        raise AssertionError(f"{ordner} ist beschreibbar")
    Path("/stand/probe").write_text("x")
    Path("/stand/probe").unlink()
    rechte = next(z.split()[1] for z in Path("/proc/self/status").read_text().splitlines() if z.startswith("CapEff"))
    assert int(rechte, 16) == 0, rechte
    assert not {p.name for p in Path("/app").iterdir()} - {"app.py", "quellen.py", "sensor.py", "static", "requirements.txt"}
    print("Container: nicht root, keine Sonderrechte, beschreibbar ist nur /stand")
