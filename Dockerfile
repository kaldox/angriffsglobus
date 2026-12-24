# Angriffsglobus. Drin sind nur Programm und Webseite; Ortsdaten, Stand und Token kommen erst beim Start dazu (docker-compose.yml).
# Das Grund-Image steht mit Prüfsumme da, die Pakete ebenfalls (requirements.txt): Gebaut wird immer aus genau denselben Teilen.
FROM python:3.13-slim@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes --only-binary=:all: -r requirements.txt

COPY app.py quellen.py sensor.py ./
COPY static ./static

USER 1000:1000
EXPOSE 8096

HEALTHCHECK --interval=60s --timeout=5s --retries=3 --start-period=60s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8096/healthz', timeout=4)"]

# Nur ein Prozess: Alle offenen Seiten teilen sich dieselben Daten, jede Quelle wird nur einmal abgefragt.
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8096", "--no-access-log", "--no-server-header"]
