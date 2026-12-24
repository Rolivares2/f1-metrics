"""Guarda una sesión de telemetría y la lee para el análisis."""
import gzip
import json
import unicodedata
from datetime import datetime

from app.accumulator import TRACE_FIELDS, trace_columns
from app.points import points_for
from app.names import PENALTIES, INFRINGEMENTS, lookup


def _json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _plain(text):
    return "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c)).lower()


class TelemetryStore:
    def __init__(self, repo):
        self.repo = repo

    def capture_enabled(self):
        return self.repo.setting("capture", "1") == "1"

    def active_season(self, create=False):
        chosen = int(self.repo.setting("activeSeason", 0))
        if chosen and self.repo.season_exists(chosen):
            return chosen
        latest = self.repo.get("SELECT id FROM seasons ORDER BY id DESC LIMIT 1")
        if latest:
            return latest["id"]
        return self.repo.create_season("Temporada 1") if create else None

    def _unify_names(self, season_id, record):
        """Reutiliza la grafía de un piloto que ya exista en la temporada."""
        known = {_plain(r["driver"]): r["driver"] for r in self.repo.all(
            "SELECT DISTINCT r.driver FROM results r JOIN sessions s ON s.id = r.session_id WHERE s.season_id = ?", season_id)}
        for result in record["results"]:
            match = known.get(_plain(result["driver"]))
            if match:
                result["driver"] = match
                for d in record["drivers"]:
                    if d["carIndex"] == result["carIndex"]:
                        d["participant"]["driver"] = match

    def _round_for(self, season_id, record):
        repo, s = self.repo, record["session"]
        if record["type"] == "Contrarreloj":
            # ronda 0: no altera la numeración del campeonato
            row = repo.get("SELECT id FROM rounds WHERE season_id = ? AND number = 0", season_id)
            return row["id"] if row else repo.run(
                "INSERT INTO rounds (season_id, number, name) VALUES (?, 0, 'Contrarreloj')", season_id).lastrowid
        if s["weekendLinkIdentifier"]:
            same = repo.get("SELECT s.round_id AS id FROM telemetry_sessions t JOIN sessions s ON s.id = t.session_id "
                            "WHERE s.season_id = ? AND t.weekend_link = ? AND t.track_id = ? ORDER BY s.id DESC LIMIT 1",
                            season_id, s["weekendLinkIdentifier"], s["trackId"])
            if same:
                return same["id"]
        open_round = repo.pick_round(season_id, record["type"])
        if open_round is None:
            return None
        name = repo.get_round(open_round)["name"]
        return open_round if not name or name == record["gp"] else repo.create_round(season_id)

    def _free_uid(self, record):
        """Identificador con el que guardar la sesión, o `None` si ya está guardada.

        Algunos mods repiten el identificador de sesión en carreras distintas: solo es la misma
        si además coinciden las posiciones y las mejores vueltas.
        """
        uid, copy = record["uid"], 1
        new = sorted((r["pos"], r["bestMs"] or 0) for r in record["results"])
        while row := self.repo.get("SELECT session_id AS sid FROM telemetry_sessions WHERE uid = ?", uid):
            stored = self.repo.all("SELECT pos, best_ms AS bestMs FROM results WHERE session_id = ?", row["sid"])
            if sorted((r["pos"], r["bestMs"] or 0) for r in stored) == new:
                return None
            copy += 1
            uid = f"{record['uid']}-{copy}"
        return uid

    def save(self, record, played_at=None):
        repo = self.repo
        with repo.tx():
            uid = self._free_uid(record)
            if uid is None:
                return None
            record = {**record, "uid": uid}
            season_id = self.active_season(create=True)
            self._unify_names(season_id, record)
            session_id = repo.find_similar(season_id, record["results"], telemetry=False)
            if session_id:
                round_id = repo.get_session(session_id)["roundId"]
            else:
                inserted = repo.insert_session(
                    season_id, record["type"], f"udp:{record['uid']}", "Telemetría UDP",
                    played_at or datetime.now().isoformat(timespec="seconds"), record["results"], record["incidents"],
                    self._round_for(season_id, record))
                session_id, round_id = inserted["sessionId"], inserted["roundId"]
            current = repo.get_round(round_id)
            if not current["name"]:
                repo.run("UPDATE rounds SET name = ? WHERE id = ?", record["gp"], round_id)
            self._insert(session_id, record)
        return {"sessionId": session_id, "seasonId": season_id, "roundNumber": current["number"],
                "type": record["type"], "gp": record["gp"]}

    def _insert(self, sid, rec):
        repo, s = self.repo, rec["session"]
        repo.run(
            "INSERT INTO telemetry_sessions (session_id, uid, track_id, gp, circuit, session_type, season_link, weekend_link, "
            "total_laps, track_length, ai_difficulty, weather, track_temp, air_temp, game_version, packet_format, info, extra) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            sid, rec["uid"], s["trackId"], rec["gp"], rec["circuit"], s["sessionType"], s["seasonLinkIdentifier"],
            s["weekendLinkIdentifier"], s["totalLaps"], s["trackLength"], s["aiDifficulty"], s["weather"],
            s["trackTemperature"], s["airTemperature"], rec["gameVersion"], rec["packetFormat"], _json(s),
            _json({"lapPositions": rec["lapPositions"], "lobby": rec["lobby"], "timeTrial": rec["timeTrial"]}))
        for d in rec["drivers"]:
            i, p, c = d["carIndex"], d["participant"], d["classification"]
            repo.run("INSERT INTO t_participants VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", sid, i, p["driver"], p["team"],
                     p["driverId"], p["teamId"], p["raceNumber"], p["nationality"], int(p["isPlayer"]), int(p["ai"]), _json(p["data"]))
            repo.run("INSERT INTO t_classification VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", sid, i, c["position"],
                     c["num_laps"], c["grid_position"], c["points"], c["num_pit_stops"], int(c["result_status"]), c["reason"],
                     c["best_lap_time_ms"], c["total_race_time_s"], c["penalties_time_s"], c["num_penalties"])
            repo.many("INSERT INTO t_laps VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
                (sid, i, x["lap"], x["time"], x["s1"], x["s2"], x["s3"], int(x["valid"]), x["position"], x["compound"],
                 x["tyreAge"], x["fuel"], x["ers"], x["topSpeed"], int(x["pit"]), x["wear"],
                 _json(x["damage"]) if x["damage"] else None, _json(x["assists"]) if x["assists"] else None) for x in d["laps"]])
            repo.many("INSERT INTO t_stints VALUES (?, ?, ?, ?, ?, ?, ?)", [
                (sid, i, x["stint"], x["startLap"], x["endLap"], x["actual"], x["visual"]) for x in d["stints"]])
            if d["setup"]:
                repo.run("INSERT INTO t_setups VALUES (?, ?, ?)", sid, i, _json(d["setup"]))
            repo.many("INSERT INTO t_snapshots VALUES (?, ?, ?, ?)",
                      [(sid, i, kind, _json(v)) for kind, v in d["snapshots"].items() if v])
            repo.many("INSERT INTO t_traces VALUES (?, ?, ?, ?, ?)", [
                (sid, i, t["lap"], len(t["samples"]), gzip.compress(_json(t["samples"]).encode())) for t in d["traces"]])
        repo.many("INSERT INTO t_events (session_id, session_time, lap, code, car_index, other_index, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
                  [(sid, e["time"], e["lap"], e["code"], e["car"], e["other"], _json(e["details"])) for e in rec["events"]])
        repo.many("INSERT INTO t_weather VALUES (?, ?, ?, ?, ?)",
                  [(sid, w["time"], w["weather"], w["trackTemp"], w["airTemp"]) for w in rec["weather"]])

    def detail(self, sid):
        repo = self.repo
        t = repo.get("SELECT t.*, s.type, s.played_at AS playedAt, r.number AS round, r.name AS roundName, r.season_id AS seasonId FROM telemetry_sessions t "
                     "JOIN sessions s ON s.id = t.session_id JOIN rounds r ON r.id = s.round_id WHERE t.session_id = ?", sid)
        if not t:
            return None
        drivers = repo.all(
            "SELECT p.car_index AS car, p.driver, p.team, p.race_number AS number, p.is_player AS isPlayer, p.ai, c.position, "
            "c.laps, c.grid, c.points, c.stops, c.status, c.reason, c.best_ms AS bestMs, c.total_time AS totalTime, "
            "c.penalty_secs AS penaltySecs, c.num_penalties AS numPenalties FROM t_participants p "
            "JOIN t_classification c ON c.session_id = p.session_id AND c.car_index = p.car_index "
            "WHERE p.session_id = ? ORDER BY c.position", sid)
        aliases = {a["f"]: a["t"] for a in repo.all(
            "SELECT a.alias_from AS f, a.alias_to AS t FROM aliases a JOIN sessions s ON s.season_id = a.season_id WHERE s.id = ?", sid)}
        system = repo.points_system(t["seasonId"])
        for d in drivers:
            d["driver"] = aliases.get(d["driver"], d["driver"])
            # status 3 = terminó la carrera
            d["points"] = points_for(system, t["type"], d["position"], d["status"] == 3, d["points"])

        events = repo.all("SELECT session_time AS time, lap, code, car_index AS car, other_index AS other, data FROM t_events "
                          "WHERE session_id = ? ORDER BY session_time, id", sid)
        for e in events:
            e["data"] = json.loads(e["data"])
            if e["code"] == "PENA":
                e["text"] = (f"{lookup(PENALTIES, e['data']['penaltyType'], 'Sanción')}: "
                             f"{lookup(INFRINGEMENTS, e['data']['infringementType'], 'infracción')}")
        laps = repo.all(
            "SELECT car_index AS car, lap, time_ms AS time, s1_ms AS s1, s2_ms AS s2, s3_ms AS s3, valid, position, compound, "
            "tyre_age AS tyreAge, fuel_kg AS fuel, ers_j AS ers, top_speed AS topSpeed, pit, wear_avg AS wear, assists "
            "FROM t_laps WHERE session_id = ? ORDER BY car_index, lap", sid)
        for lap in laps:
            lap["assists"] = json.loads(lap["assists"]) if lap["assists"] else None
        blob = lambda sql: [{"car": r["car"], **json.loads(r["data"])} for r in repo.all(sql, sid)]
        return {
            "session": {"id": sid, "type": t["type"], "playedAt": t["playedAt"], "round": t["round"], "roundName": t["roundName"],
                        "gp": t["gp"], "circuit": t["circuit"], "sessionType": t["session_type"], "totalLaps": t["total_laps"],
                        "trackLength": t["track_length"], "aiDifficulty": t["ai_difficulty"], "gameVersion": t["game_version"]},
            "info": json.loads(t["info"]),
            "drivers": drivers,
            "laps": laps,
            "stints": repo.all("SELECT car_index AS car, stint, start_lap AS startLap, end_lap AS endLap, visual_compound AS compound, "
                               "actual_compound AS actual FROM t_stints WHERE session_id = ? ORDER BY car_index, stint", sid),
            "events": events,
            "weather": repo.all("SELECT session_time AS time, weather, track_temp AS trackTemp, air_temp AS airTemp "
                                "FROM t_weather WHERE session_id = ? ORDER BY session_time", sid),
            "lapPositions": json.loads(t["extra"])["lapPositions"],
            "setups": blob("SELECT car_index AS car, data FROM t_setups WHERE session_id = ?"),
            "damage": blob("SELECT car_index AS car, data FROM t_snapshots WHERE session_id = ? AND kind = 'damage'"),
            "traces": repo.all("SELECT car_index AS car, lap, samples FROM t_traces WHERE session_id = ? ORDER BY car_index, lap", sid),
        }

    def trace(self, sid, car, lap):
        row = self.repo.get("SELECT data FROM t_traces WHERE session_id = ? AND car_index = ? AND lap = ?", sid, car, lap)
        if not row:
            return None
        samples = json.loads(gzip.decompress(row["data"]))
        return {"fields": trace_columns(len(samples[0])) if samples else TRACE_FIELDS, "samples": samples}
