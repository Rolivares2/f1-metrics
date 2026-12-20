"""Arranca F1 Metrics: receptor de telemetría, API y web.

Variables de entorno opcionales: PORT, UDP_PORT, UDP_HOST, DB_FILE.
"""
import logging
import os
from pathlib import Path

import uvicorn

from app.api import create_app
from app.db import Repo
from app.store import TelemetryStore
from app.telemetry import TelemetryService

ROOT = Path(__file__).resolve().parent


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    db_file = Path(os.environ.get("DB_FILE") or ROOT / "data" / "f1.db")
    port = int(os.environ.get("PORT") or 3000)

    repo = Repo(db_file)
    store = TelemetryStore(repo)
    telemetry = TelemetryService(store, capture_dir=db_file.parent / "captures")
    # UDP escucha en la red local para recibir desde una consola u otro PC
    telemetry.listen(os.environ.get("UDP_HOST", "0.0.0.0"), int(os.environ.get("UDP_PORT") or 20777))

    # interfaz de React si está compilada; si no, la anterior en JavaScript
    web = ROOT / "web" / "my-app" / "dist"
    if not (web / "index.html").exists():
        web = ROOT / "web" / "legacy"
        logging.info("Interfaz React sin compilar: ejecuta `npm ci && npm run build` en web/my-app")
    app = create_app(repo, store, telemetry, web)
    logging.info("F1 Metrics listo en http://localhost:%s", port)
    # La web solo se sirve en este equipo: no hay autenticación.
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
