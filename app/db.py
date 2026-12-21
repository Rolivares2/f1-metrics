"""SQLite: campeonato (temporadas, rondas, sesiones, resultados) y telemetría."""
import hashlib
from app.points import GAME, points_for
import json
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path

_REF = "session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE"

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS seasons (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS rounds (id INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE, number INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE, type TEXT NOT NULL, hash TEXT NOT NULL,
  source_file TEXT NOT NULL DEFAULT '', played_at TEXT NOT NULL, UNIQUE (season_id, hash));
CREATE TABLE IF NOT EXISTS results (id INTEGER PRIMARY KEY AUTOINCREMENT, {_REF}, pos INTEGER NOT NULL,
  driver TEXT NOT NULL, team TEXT NOT NULL DEFAULT '', grid INTEGER NOT NULL DEFAULT 0, stops INTEGER NOT NULL DEFAULT 0,
  best TEXT NOT NULL DEFAULT '', best_ms INTEGER, time TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'FIN',
  points INTEGER NOT NULL DEFAULT 0, human INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY AUTOINCREMENT, {_REF}, time TEXT NOT NULL DEFAULT '',
  lap INTEGER NOT NULL DEFAULT 0, driver TEXT NOT NULL DEFAULT '', team TEXT NOT NULL DEFAULT '',
  incident TEXT NOT NULL DEFAULT '', penalty TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS aliases (season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  alias_from TEXT NOT NULL, alias_to TEXT NOT NULL, PRIMARY KEY (season_id, alias_from));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_sessions (session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  uid TEXT NOT NULL UNIQUE, track_id INTEGER, gp TEXT, circuit TEXT, session_type INTEGER, season_link INTEGER,
  weekend_link INTEGER, total_laps INTEGER, track_length INTEGER, ai_difficulty INTEGER, weather INTEGER,
  track_temp INTEGER, air_temp INTEGER, game_version TEXT, packet_format INTEGER, info TEXT NOT NULL, extra TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS t_participants ({_REF}, car_index INTEGER NOT NULL, driver TEXT, team TEXT,
  driver_id INTEGER, team_id INTEGER, race_number INTEGER, nationality INTEGER, is_player INTEGER, ai INTEGER, data TEXT,
  PRIMARY KEY (session_id, car_index));
CREATE TABLE IF NOT EXISTS t_classification ({_REF}, car_index INTEGER NOT NULL, position INTEGER, laps INTEGER,
  grid INTEGER, points INTEGER, stops INTEGER, status INTEGER, reason TEXT, best_ms INTEGER, total_time REAL,
  penalty_secs INTEGER, num_penalties INTEGER, PRIMARY KEY (session_id, car_index));
CREATE TABLE IF NOT EXISTS t_laps ({_REF}, car_index INTEGER NOT NULL, lap INTEGER NOT NULL, time_ms INTEGER,
  s1_ms INTEGER, s2_ms INTEGER, s3_ms INTEGER, valid INTEGER, position INTEGER, compound INTEGER, tyre_age INTEGER,
  fuel_kg REAL, ers_j REAL, top_speed INTEGER, pit INTEGER, wear_avg REAL, damage TEXT, assists TEXT,
  PRIMARY KEY (session_id, car_index, lap));
CREATE TABLE IF NOT EXISTS t_stints ({_REF}, car_index INTEGER NOT NULL, stint INTEGER NOT NULL, start_lap INTEGER,
  end_lap INTEGER, actual_compound INTEGER, visual_compound INTEGER, PRIMARY KEY (session_id, car_index, stint));
CREATE TABLE IF NOT EXISTS t_events (id INTEGER PRIMARY KEY AUTOINCREMENT, {_REF}, session_time REAL, lap INTEGER,
  code TEXT, car_index INTEGER, other_index INTEGER, data TEXT);
CREATE TABLE IF NOT EXISTS t_weather ({_REF}, session_time REAL, weather INTEGER, track_temp INTEGER, air_temp INTEGER);
CREATE TABLE IF NOT EXISTS t_setups ({_REF}, car_index INTEGER NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (session_id, car_index));
CREATE TABLE IF NOT EXISTS t_snapshots ({_REF}, car_index INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (session_id, car_index, kind));
CREATE TABLE IF NOT EXISTS t_traces ({_REF}, car_index INTEGER NOT NULL, lap INTEGER NOT NULL, samples INTEGER NOT NULL,
  data BLOB NOT NULL, PRIMARY KEY (session_id, car_index, lap));
CREATE INDEX IF NOT EXISTS idx_rounds_season ON rounds(season_id, number);
CREATE INDEX IF NOT EXISTS idx_sessions_round ON sessions(round_id);
CREATE INDEX IF NOT EXISTS idx_results_session ON results(session_id);
CREATE INDEX IF NOT EXISTS idx_events_session ON t_events(session_id);
"""


def hash_text(text):
    return hashlib.sha256(text.replace("\r\n", "\n").strip().encode("utf-8")).hexdigest()


class Repo:
    """Una sola conexión compartida por el hilo UDP y la API, protegida con un candado."""

    def __init__(self, path):
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        self._depth = 0
        self.db.executescript("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;" + SCHEMA)
        if "assists" not in [c["name"] for c in self.all("PRAGMA table_info(t_laps)")]:
            self.run("ALTER TABLE t_laps ADD COLUMN assists TEXT")

    @contextmanager
    def tx(self):
        """Transacción reentrante."""
        with self.lock:
            outer = self._depth == 0
            if outer:
                self.db.execute("BEGIN")
            self._depth += 1
            try:
                yield
            except BaseException:
                self._depth -= 1
                if outer:
                    self.db.execute("ROLLBACK")
                raise
            self._depth -= 1
            if outer:
                self.db.execute("COMMIT")

    def all(self, sql, *params):
        with self.lock:
            return [dict(r) for r in self.db.execute(sql, params).fetchall()]

    def get(self, sql, *params):
        rows = self.all(sql, *params)
        return rows[0] if rows else None

    def run(self, sql, *params):
        with self.lock:
            return self.db.execute(sql, params)

    def many(self, sql, rows):
        with self.lock:
            self.db.executemany(sql, rows)

    # ---------- ajustes y temporadas ----------
    def setting(self, key, fallback=None):
        row = self.get("SELECT value FROM settings WHERE key = ?", key)
        return row["value"] if row else fallback

    def set_setting(self, key, value):
        self.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, str(value))

    def points_system(self, season_id):
        return self.setting(f"points:{season_id}", GAME)

    def list_seasons(self):
        return self.all("""
            SELECT s.id, s.name, s.created_at AS createdAt,
              (SELECT COUNT(*) FROM rounds r WHERE r.season_id = s.id AND r.number > 0) AS rounds,
              EXISTS (SELECT 1 FROM settings x WHERE x.key = 'finished:' || s.id AND x.value = '1') AS finished,
              COALESCE((SELECT x.value FROM settings x WHERE x.key = 'points:' || s.id), 'game') AS pointsSystem
            FROM seasons s ORDER BY s.id DESC""")

    def create_season(self, name):
        return self.run("INSERT INTO seasons (name) VALUES (?)", name).lastrowid

    def season_exists(self, season_id):
        return self.get("SELECT 1 AS x FROM seasons WHERE id = ?", season_id) is not None

    def season_data(self, season_id):
        with self.lock:
            season = self.get("SELECT id, name, created_at AS createdAt FROM seasons WHERE id = ?", season_id)
            if not season:
                return None
            rounds = self.all("SELECT id, number, name FROM rounds WHERE season_id = ? ORDER BY number", season_id)
            telemetry = "(SELECT {} FROM telemetry_sessions t WHERE t.session_id = sessions.id)"
            sessions = self.all(f"""
                SELECT id, round_id AS roundId, type, source_file AS sourceFile, played_at AS playedAt,
                  EXISTS (SELECT 1 FROM telemetry_sessions t WHERE t.session_id = sessions.id) AS telemetry,
                  {telemetry.format('gp')} AS gp, {telemetry.format('circuit')} AS circuit,
                  {telemetry.format("json_extract(info, '$.gameMode')")} AS gameMode,
                  {telemetry.format("json_extract(info, '$.networkGame')")} AS online,
                  (SELECT driver FROM t_participants p WHERE p.session_id = sessions.id AND p.is_player = 1) AS player
                FROM sessions WHERE season_id = ? ORDER BY played_at, id""", season_id)
            results = self.all("""
                SELECT r.id, r.session_id AS sessionId, r.pos, r.driver, r.team, r.grid, r.stops, r.best,
                  r.best_ms AS bestMs, r.time, r.status, r.points, r.human
                FROM results r JOIN sessions s ON s.id = r.session_id WHERE s.season_id = ? ORDER BY r.pos""", season_id)
            incidents = self.all("""
                SELECT i.session_id AS sessionId, i.time, i.lap, i.driver, i.team, i.incident, i.penalty
                FROM incidents i JOIN sessions s ON s.id = i.session_id WHERE s.season_id = ? ORDER BY i.id""", season_id)
            aliases = self.all("SELECT alias_from AS f, alias_to AS t FROM aliases WHERE season_id = ?", season_id)

        system = self.points_system(season_id)
        season["pointsSystem"] = system
        by_session = {s["id"]: {**s, "results": [], "incidents": []} for s in sessions}
        for r in results:
            r = {**r, "points": points_for(system, by_session[r["sessionId"]]["type"], r["pos"], r["status"] == "FIN", r["points"])}
            by_session[r["sessionId"]]["results"].append({**r, "human": bool(r["human"])})
        for i in incidents:
            by_session[i["sessionId"]]["incidents"].append(i)
        by_round = {r["id"]: {**r, "sessions": []} for r in rounds}
        for s in by_session.values():
            by_round[s["roundId"]]["sessions"].append(s)
        return {"season": season, "rounds": list(by_round.values()), "aliases": {a["f"]: a["t"] for a in aliases}}

    # ---------- rondas ----------
    def renumber(self, season_id):
        rows = self.all("SELECT id FROM rounds WHERE season_id = ? AND number > 0 ORDER BY number, id", season_id)
        for index, row in enumerate(rows):
            self.run("UPDATE rounds SET number = ? WHERE id = ?", index + 1, row["id"])

    def create_round(self, season_id, name=""):
        number = self.get("SELECT COALESCE(MAX(number), 0) + 1 AS n FROM rounds WHERE season_id = ?", season_id)["n"]
        return self.run("INSERT INTO rounds (season_id, number, name) VALUES (?, ?, ?)", season_id, number, name).lastrowid

    def get_round(self, round_id):
        return self.get("SELECT id, season_id AS seasonId, number, name FROM rounds WHERE id = ?", round_id)

    def move_round(self, round_id, direction):
        current = self.get_round(round_id)
        if not current or current["number"] == 0:
            return
        compare, order = ("<", "DESC") if direction == "up" else (">", "ASC")
        other = self.get(f"SELECT id, number FROM rounds WHERE season_id = ? AND number {compare} ? AND number > 0 "
                         f"ORDER BY number {order} LIMIT 1", current["seasonId"], current["number"])
        if other:
            with self.tx():
                self.run("UPDATE rounds SET number = ? WHERE id = ?", other["number"], current["id"])
                self.run("UPDATE rounds SET number = ? WHERE id = ?", current["number"], other["id"])

    def delete_round(self, round_id):
        current = self.get_round(round_id)
        if current:
            with self.tx():
                self.run("DELETE FROM rounds WHERE id = ?", round_id)
                self.renumber(current["seasonId"])
        return current is not None

    def prune_empty_rounds(self, season_id):
        self.run("DELETE FROM rounds WHERE season_id = ? AND NOT EXISTS "
                 "(SELECT 1 FROM sessions s WHERE s.round_id = rounds.id)", season_id)
        self.renumber(season_id)

    # ---------- sesiones ----------
    def has_hash(self, season_id, digest):
        return self.get("SELECT 1 AS x FROM sessions WHERE season_id = ? AND hash = ?", season_id, digest) is not None

    def get_session(self, session_id):
        return self.get("SELECT id, season_id AS seasonId, round_id AS roundId, type FROM sessions WHERE id = ?", session_id)

    def pick_round(self, season_id, session_type):
        """Una clasificación o sprint se une a la última ronda si aún no tiene carrera; si no, ronda nueva."""
        last = self.get("SELECT id FROM rounds WHERE season_id = ? AND number > 0 ORDER BY number DESC LIMIT 1", season_id)
        if not last:
            return None
        types = {s["type"] for s in self.all("SELECT type FROM sessions WHERE round_id = ?", last["id"])}
        return None if "Carrera" in types or session_type in types else last["id"]

    def find_similar(self, season_id, results, telemetry):
        """Misma clasificación ya guardada por la otra vía (CSV o UDP)."""
        mine = [r for r in results if r["bestMs"]]
        if len(mine) < 3:
            return None
        rows = self.all(f"SELECT id FROM sessions WHERE season_id = ? AND {'' if telemetry else 'NOT'} EXISTS "
                        "(SELECT 1 FROM telemetry_sessions t WHERE t.session_id = sessions.id) ORDER BY id DESC", season_id)
        for row in rows:
            theirs = {r["pos"]: r["bestMs"] for r in self.all(
                "SELECT pos, best_ms AS bestMs FROM results WHERE session_id = ? AND best_ms IS NOT NULL", row["id"])}
            same = sum(1 for r in mine if theirs.get(r["pos"]) == r["bestMs"])
            if same >= 0.8 * max(len(mine), len(theirs)):
                return row["id"]
        return None

    def insert_session(self, season_id, session_type, digest, source, played_at, results, incidents, round_id=None):
        with self.tx():
            rid = round_id or self.pick_round(season_id, session_type)
            new_round = rid is None
            if new_round:
                rid = self.create_round(season_id)
            sid = self.run("INSERT INTO sessions (season_id, round_id, type, hash, source_file, played_at) VALUES (?, ?, ?, ?, ?, ?)",
                           season_id, rid, session_type, digest, source, played_at).lastrowid
            self.many("INSERT INTO results (session_id, pos, driver, team, grid, stops, best, best_ms, time, status, points, human) "
                      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                      [(sid, r["pos"], r["driver"], r["team"], r["grid"], r["stops"], r["best"], r["bestMs"], r["time"],
                        r["status"], r["points"], int(r["human"])) for r in results])
            self.many("INSERT INTO incidents (session_id, time, lap, driver, team, incident, penalty) VALUES (?, ?, ?, ?, ?, ?, ?)",
                      [(sid, i["time"], i["lap"], i["driver"], i["team"], i["incident"], i["penalty"]) for i in incidents])
            number = self.get_round(rid)["number"]
        return {"sessionId": sid, "roundId": rid, "roundNumber": number, "newRound": new_round}

    def update_session(self, session_id, session_type=None, round_id=None):
        session = self.get_session(session_id)
        if not session:
            return False
        with self.tx():
            if session_type:
                self.run("UPDATE sessions SET type = ? WHERE id = ?", session_type, session_id)
            if round_id is not None:
                target = self.get_round(round_id)
                if not target or target["seasonId"] != session["seasonId"]:
                    raise ValueError("Ronda de destino no válida")
                self.run("UPDATE sessions SET round_id = ? WHERE id = ?", round_id, session_id)
            self.prune_empty_rounds(session["seasonId"])
        return True

    def delete_session(self, session_id):
        session = self.get_session(session_id)
        if session:
            with self.tx():
                self.run("DELETE FROM sessions WHERE id = ?", session_id)
                self.prune_empty_rounds(session["seasonId"])
        return session is not None

    def set_alias(self, season_id, source, target):
        with self.tx():
            if not target or target == source:
                self.run("DELETE FROM aliases WHERE season_id = ? AND alias_from = ?", season_id, source)
                return
            self.run("UPDATE aliases SET alias_to = ? WHERE season_id = ? AND alias_to = ?", target, season_id, source)
            self.run("INSERT OR REPLACE INTO aliases (season_id, alias_from, alias_to) VALUES (?, ?, ?)", season_id, source, target)
            self.run("DELETE FROM aliases WHERE season_id = ? AND alias_from = alias_to", season_id)
