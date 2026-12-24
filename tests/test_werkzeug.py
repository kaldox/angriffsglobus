"""Tests für die Vorführung mit Beispieldaten und das Holen der Ortsdaten, ohne Netz."""
import ast
import hashlib
import io
import json
import re
from pathlib import Path

import pytest
from starlette.testclient import TestClient

import app as globus
import beispiel
import ortsdaten_laden as laden
import quellen as q

HAUPTORDNER = Path(__file__).resolve().parent.parent


# ---------- Vorführung ----------

@pytest.fixture(params=[False, True], ids=["voll", "freunde"])
def vorfuehrung(request, monkeypatch):
    def verboten(*_, **__):
        raise AssertionError("Die Vorführung darf nichts abfragen")
    monkeypatch.setattr(globus.httpx, "AsyncClient", verboten)
    monkeypatch.setattr(globus, "FREUNDE", request.param)
    with TestClient(beispiel.app) as c:
        yield c


def test_vorfuehrung_ist_immer_angeschrieben(vorfuehrung):
    """Erfundene Angriffe dürfen nie aussehen wie echte"""
    for pfad in ("/", "/index.html"):
        seite = vorfuehrung.get(pfad).text
        assert "<title>Angriffsglobus, Beispieldaten</title>" in seite
        assert seite.count("<mark>Beispieldaten</mark>") == 2 and "Alles hier ist erfunden." in seite
    assert "script-src 'self'" in vorfuehrung.get("/").headers["content-security-policy"]


def test_vorfuehrung_ohne_hinweis_startet_nicht():
    """Ändert jemand die Seite so, dass der Hinweis keinen Platz mehr findet, soll das auffallen"""
    datei = globus.Datei(globus.TYPEN[".html"], b"<title>Angriffsglobus</title><h1>Anders</h1>")
    with pytest.raises(RuntimeError, match="Beispieldaten"):
        beispiel.anschreiben({"index.html": datei})


def test_vorfuehrung_nur_adressen_die_niemandem_gehoeren(vorfuehrung):
    """198.18.0.0/15 ist für Messungen reserviert (RFC 2544). Eine andere Adresse könnte jemandem gehören."""
    texte = [vorfuehrung.get("/api/lage").text, vorfuehrung.get("/api/strom").text,
             *(vorfuehrung.get(f"/api/land/{land}").text for land in ("CH", "DE", "US"))]
    gefunden = [ip for text in texte for ip in re.findall(r"\b\d{1,3}\.\d{1,3}\.\d{1,3}\.(?:\d{1,3}|x)\b", text)]
    assert len(gefunden) > 100 and all(re.match(r"198\.1[89]\.", ip) for ip in gefunden)


def test_vorfuehrung_fuellt_die_seite(vorfuehrung):
    lage = vorfuehrung.get("/api/lage").json()
    assert 30_000 < lage["gesamt"] < 50_000
    strom = vorfuehrung.get("/api/strom").json()["strom"]
    ziele = {e[10] for e in strom}
    assert len(strom) > 2000 and "CH" in ziele and ziele <= set(beispiel.SENSOREN)
    assert vorfuehrung.get("/healthz").text == "ok"


# ---------- Ortsdaten ----------

class Angebot:
    """Spielt GitHub: eine Veröffentlichung mit drei Dateien, jede mit Prüfsumme"""

    def __init__(self):
        self.dateien = {name: f"Inhalt von {name}".encode() * 50 for name in laden.DATEIEN}
        self.summen = {name: "sha256:" + hashlib.sha256(roh).hexdigest() for name, roh in self.dateien.items()}
        self.geholt = []

    def __call__(self, adresse):
        name = adresse.rsplit("/", 1)[1]
        if name in self.dateien:
            self.geholt.append(name)
            return io.BytesIO(self.dateien[name])
        assert adresse == laden.VEROEFFENTLICHUNG
        return io.BytesIO(json.dumps({"assets": [{"name": "anderes.csv", "digest": None, "browser_download_url": "https://github.example/anderes.csv"}] + [
            {"name": n, "digest": s, "browser_download_url": f"https://github.example/{n}"} for n, s in self.summen.items()]}).encode())


@pytest.fixture
def angebot(monkeypatch):
    a = Angebot()
    monkeypatch.setattr(laden, "oeffnen", a)
    return a


def test_ortsdaten_holen_nur_was_fehlt(angebot, tmp_path, capsys):
    ordner = tmp_path / "ortsdaten"
    assert laden.main([], ordner) == 0
    assert {p.name: p.read_bytes() for p in ordner.iterdir()} == angebot.dateien
    angebot.geholt.clear()
    assert laden.main([], ordner) == 0 and angebot.geholt == [] and capsys.readouterr().out.count("aktuell") == 3
    (ordner / laden.DATEIEN[0]).write_bytes(b"alt")
    assert laden.main([], ordner) == 0 and angebot.geholt == [laden.DATEIEN[0]]


def test_ortsdaten_mit_falscher_pruefsumme_werden_nicht_eingesetzt(angebot, tmp_path, capsys):
    name = laden.DATEIEN[0]
    (tmp_path / name).write_bytes(b"die alte Fassung")
    angebot.dateien[name] = b"untergeschoben"
    assert laden.main([], tmp_path) == 1 and "Prüfsumme" in capsys.readouterr().err
    assert name in angebot.geholt and (tmp_path / name).read_bytes() == b"die alte Fassung"
    assert not list(tmp_path.glob("*.neu"))


def test_ortsdaten_ohne_pruefsumme_oder_viel_zu_gross(angebot, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(laden, "GRENZE", 100)
    assert laden.main([], tmp_path) == 1 and "grösser" in capsys.readouterr().err
    angebot.summen[laden.DATEIEN[2]] = None
    assert laden.main([], tmp_path) == 1 and laden.DATEIEN[2] in capsys.readouterr().err
    assert not list(tmp_path.iterdir())


def test_ortsdaten_nur_pruefen_holt_nichts(angebot, tmp_path, capsys):
    assert laden.main(["--pruefen"], tmp_path) == 1 and capsys.readouterr().out.count("fehlt") == 3
    assert angebot.geholt == [] and not list(tmp_path.iterdir())
    assert laden.main(["--quatsch"], tmp_path) == 2 and angebot.geholt == []


def test_ortsdaten_nur_verschluesselt():
    with pytest.raises(ValueError, match="keine sichere Adresse"):
        laden.oeffnen("http://example.org/dbip-asn.mmdb")


def test_fehlende_ortsdaten_sagen_was_zu_tun_ist(tmp_path):
    assert laden.DATEIEN == q.ORTSDATEN
    with pytest.raises(FileNotFoundError, match="ortsdaten_laden.py") as fehler:
        q.Geo(tmp_path, globus.STATISCH / "welt/laender.json")
    assert all(name in str(fehler.value) for name in q.ORTSDATEN)


# ---------- Was sonst noch zusammenpassen muss ----------

def test_alles_laeuft_ab_python_3_11():
    dateien = [p for muster in ("*.py", "*.pyw", "werkzeug/*.py", "tests/*.py") for p in HAUPTORDNER.glob(muster)]
    assert len(dateien) >= 9
    for p in dateien:
        ast.parse(p.read_text("utf-8"), p.name, feature_version=(3, 11))


def test_pakete_haben_feste_fassung_und_pruefsumme():
    """Ohne Prüfsumme könnte ein ausgetauschtes Paket unbemerkt ins Image kommen"""
    direkt = set(re.findall(r"^[a-z][\w-]*", (HAUPTORDNER / "requirements.in").read_text("utf-8"), re.M))
    for zeile in re.sub(r"\\\n", " ", (HAUPTORDNER / "requirements.txt").read_text("utf-8")).splitlines():
        if zeile and not zeile.lstrip().startswith("#"):
            assert re.match(r"[a-z0-9-]+==[\w.]+ ", zeile) and "--hash=sha256:" in zeile, zeile[:60]
            direkt.discard(zeile.split("==")[0])
    assert not direkt


def test_container_bekommt_nur_das_noetige():
    """Token, Stand und Ortsdaten dürfen nie ins Image geraten, und ohne eigene Einstellung ist die Seite nur auf diesem Rechner offen"""
    erlaubt = {z[1:] for z in (HAUPTORDNER / ".dockerignore").read_text("utf-8").split() if z.startswith("!")}
    assert erlaubt == {"requirements.txt", "app.py", "quellen.py", "sensor.py", "static"}
    bauplan = (HAUPTORDNER / "Dockerfile").read_text("utf-8")
    assert re.search(r"^FROM python:[\w.-]+@sha256:[0-9a-f]{64}$", bauplan, re.M) and "--require-hashes" in bauplan and "\nUSER 1000" in bauplan
    compose = (HAUPTORDNER / "docker-compose.yml").read_text("utf-8")
    assert "${GLOBUS_BIND:-127.0.0.1}:" in compose and "read_only: true" in compose and "cap_drop: [ALL]" in compose
