"""API REST, avisos en vivo (SSE) e interfaz web."""
import asyncio
import json
from datetime import datetime
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from app.csv_import import SESSION_TYPES, date_from_filename, parse_session_csv
from app.points import SYSTEMS
from app.db import hash_text
from app.standings import build_standings

MAX_CSV = 5 * 1024 * 1024


def _name(value, what="El nombre"):
    text = value.strip() if isinstance(value, str) else ""
    if not text:
        raise HTTPException(400, f"{what} es obligatorio")
    return text[:80]


def create_app(repo, store, telemetry, web_dir: Path):
    app = FastAPI(title="F1 Metrics")

    @app.exception_handler(HTTPException)
    async def on_error(_request, error):
        return JSONResponse({"error": error.detail}, status_code=error.status_code)

    def season(season_id):
        if not repo.season_exists(season_id):
            raise HTTPException(404, "Temporada no encontrada")
        return season_id

    def found(ok, what):
        if not ok:
            raise HTTPException(404, what)
        return {"ok": True}

    # ---------- temporadas ----------
    @app.get("/api/seasons")
    def seasons():
        return repo.list_seasons()

    @app.post("/api/seasons")
    def create_season(body: dict = Body(...)):
        return {"id": repo.create_season(_name(body.get("name")))}

    @app.get("/api/seasons/{season_id}")
    def season_data(season_id: int):
        data = repo.season_data(season(season_id))
        return {**data, "standings": build_standings(data["rounds"], data["aliases"])}

    @app.patch("/api/seasons/{season_id}")
    def update_season(season_id: int, body: dict = Body(...)):
        season(season_id)
        if "pointsSystem" in body:
            if body["pointsSystem"] not in SYSTEMS:
                raise HTTPException(400, "Sistema de puntos desconocido")
            repo.set_setting(f"points:{season_id}", body["pointsSystem"])
        if "finished" in body:
            repo.set_setting(f"finished:{season_id}", "1" if body["finished"] else "0")
        if "name" in body:
            repo.run("UPDATE seasons SET name = ? WHERE id = ?", _name(body["name"]), season_id)
        return {"ok": True}

    @app.delete("/api/seasons/{season_id}")
    def delete_season(season_id: int):
        repo.run("DELETE FROM seasons WHERE id = ?", season(season_id))
        return {"ok": True}

    @app.post("/api/seasons/{season_id}/import")
    def import_csv(season_id: int, body: dict = Body(...)):
        season(season_id)
        filename, content = str(body.get("filename", "")), body.get("content")
        fail = lambda status, message: {"status": status, "file": filename, "message": message}
        if not isinstance(content, str) or not content.strip():
            return fail("error", "Archivo vacío")
        if len(content) > MAX_CSV:
            raise HTTPException(413, "Archivo demasiado grande")
        try:
            parsed = parse_session_csv(content)
        except ValueError as error:
            return fail("error", str(error))
        digest = hash_text(content)
        if repo.has_hash(season_id, digest):
            return fail("duplicate", "Ya estaba importado")
        if repo.find_similar(season_id, parsed["results"], telemetry=True):
            return fail("duplicate", "Esta sesión ya se registró por telemetría")
        modified = body.get("lastModified")
        played_at = date_from_filename(filename) or datetime.fromtimestamp(
            modified / 1000 if modified else datetime.now().timestamp()).isoformat(timespec="seconds")
        saved = repo.insert_session(season_id, parsed["type"], digest, filename, played_at,
                                    parsed["results"], parsed["incidents"])
        return {"status": "imported", "file": filename, "type": parsed["type"], "roundNumber": saved["roundNumber"],
                "newRound": saved["newRound"], "sessionId": saved["sessionId"], "drivers": len(parsed["results"])}

    @app.post("/api/seasons/{season_id}/aliases")
    def set_alias(season_id: int, body: dict = Body(...)):
        target = body.get("to")
        repo.set_alias(season(season_id), _name(body.get("from"), "El piloto"),
                       target.strip()[:80] if isinstance(target, str) else "")
        return {"ok": True}

    # ---------- rondas y sesiones ----------
    @app.patch("/api/rounds/{round_id}")
    def update_round(round_id: int, body: dict = Body(...)):
        found(repo.get_round(round_id), "Ronda no encontrada")
        if isinstance(body.get("name"), str):
            repo.run("UPDATE rounds SET name = ? WHERE id = ?", body["name"].strip()[:80], round_id)
        if body.get("move") in ("up", "down"):
            repo.move_round(round_id, body["move"])
        return {"ok": True}

    @app.delete("/api/rounds/{round_id}")
    def delete_round(round_id: int):
        return found(repo.delete_round(round_id), "Ronda no encontrada")

    @app.patch("/api/sessions/{session_id}")
    def update_session(session_id: int, body: dict = Body(...)):
        session_type = body.get("type")
        if session_type is not None and session_type not in SESSION_TYPES:
            raise HTTPException(400, "Tipo de sesión no válido")
        try:
            return found(repo.update_session(session_id, session_type, body.get("roundId")), "Sesión no encontrada")
        except ValueError as error:
            raise HTTPException(400, str(error)) from None

    @app.delete("/api/sessions/{session_id}")
    def delete_session(session_id: int):
        return found(repo.delete_session(session_id), "Sesión no encontrada")

    @app.get("/api/sessions/{session_id}/telemetry")
    def telemetry_detail(session_id: int):
        detail = store.detail(session_id)
        if not detail:
            raise HTTPException(404, "Esta sesión no tiene telemetría")
        return detail

    @app.get("/api/sessions/{session_id}/traces/{car}/{lap}")
    def trace(session_id: int, car: int, lap: int):
        data = store.trace(session_id, car, lap)
        if not data:
            raise HTTPException(404, "No hay telemetría de esa vuelta")
        return data

    # ---------- en directo ----------
    def live_state():
        return {**telemetry.snapshot(), "activeSeason": store.active_season(), "capture": store.capture_enabled()}

    @app.get("/api/live")
    def live():
        return live_state()

    @app.patch("/api/live/settings")
    def live_settings(body: dict = Body(...)):
        if "activeSeason" in body:
            repo.set_setting("activeSeason", season(int(body["activeSeason"])))
        if "capture" in body:
            repo.set_setting("capture", "1" if body["capture"] else "0")
        return {"ok": True}

    @app.get("/api/live/stream")
    async def stream():
        async def events():
            sent = len(telemetry.saved_events)
            while True:
                for saved in telemetry.saved_events[sent:]:
                    yield f"event: saved\ndata: {json.dumps(saved)}\n\n"
                sent = len(telemetry.saved_events)
                yield f"event: live\ndata: {json.dumps(await asyncio.to_thread(live_state))}\n\n"
                await asyncio.sleep(1)

        return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})

    app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    return app
