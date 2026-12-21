"""Acumula los paquetes de UNA sesión y produce el registro completo al terminar."""
from dataclasses import asdict
from math import floor

from constants import PacketId
from app.names import (TEAMS, TEAMS_MOD_2009, DRIVERS, track_for, PENALTIES, INFRINGEMENTS, RESULT_REASONS, camel, lookup)
from constants import Platform
from parsers.participants import Participant

# coche que el juego no describe: se muestra con un nombre genérico en vez de romper el guardado
_EMPTY = Participant(ai_controlled=True, driver_id=255, network_id=0, team_id=255, my_team=False, race_number=0,
                     nationality=0, name="", telemetry_public=False, show_online_names=False, tech_level=0,
                     platform=Platform.UNKNOWN, livery_colours=[])

MAX_CARS = 22
TRACE_STEP_MS = 100  # ~10 muestras por segundo y coche
TRACE_FIELDS = ["dist", "time", "speed", "throttle", "brake", "steer", "gear", "rpm", "drs", "x", "z"]
# Columnas añadidas después: la altura. Las trazas guardadas antes no la tienen, así que los nombres
# se asignan según la longitud de cada fila. En memoria cada fila lleva además, en la posición 11,
# el reloj de la sesión (sirve para deshacer un flashback) y esa columna no se guarda.
TRACE_EXTRA = ["y"]


def trace_columns(width):
    """Nombres de las columnas de una fila de traza según su anchura (las antiguas son más cortas)."""
    return (TRACE_FIELDS + TRACE_EXTRA)[:width]


def rnd(value, digits=0):
    """Redondeo con los empates hacia arriba (como espera la interfaz)."""
    scale = 10 ** digits
    result = floor(value * scale + 0.5) / scale
    return result if digits else int(result)


def fmt_time(ms_total):
    if not ms_total:
        return ""
    total = rnd(ms_total)
    minutes, rest = divmod(total, 60000)
    seconds = f"{rest / 1000:.3f}".replace(".", ",")
    return f"{minutes}:{seconds.zfill(6)}" if minutes else seconds


def fmt_gap(ms_gap):
    return "+" + (fmt_time(ms_gap) or "0,000")


def as_json(obj):
    return None if obj is None else camel(asdict(obj))


class Car:
    def __init__(self):
        self.lap_data = None
        self.laps, self.traces = {}, {}
        self.top_speed, self.pitted = 0, False
        self.motion = self.telemetry = self.status = self.damage = self.setup = self.history = self.tyre_sets = None


class SessionAccumulator:
    def __init__(self, header):
        self.uid = str(header.session_uid)
        self.game_version = f"{header.game_major}.{header.game_minor}"
        self.packet_format = header.packet_format
        self.player = header.player_car_index
        self.time = 0.0
        self.session = self.participants = self.classification = self.lobby = self.time_trial = self.motion_ex = None
        self.cars = [Car() for _ in range(MAX_CARS)]
        self.events, self.weather, self.lap_positions = [], [], {}

    # ---------- entrada ----------
    def add(self, header, packet_id, data):
        self.time = header.session_time
        if header.player_car_index < MAX_CARS:
            self.player = header.player_car_index
        if packet_id == PacketId.MOTION:
            for car, motion in zip(self.cars, data):
                car.motion = motion
        elif packet_id == PacketId.SESSION:
            self._on_session(data)
        elif packet_id == PacketId.LAP_DATA:
            for car, lap in zip(self.cars, data):
                self._on_lap(car, lap)
        elif packet_id == PacketId.EVENT:
            self._on_event(data.code, data.details)
        elif packet_id == PacketId.PARTICIPANTS:
            self.participants = data
        elif packet_id == PacketId.CAR_SETUPS:
            for car, setup in zip(self.cars, data):
                if setup.front_wing or setup.rear_wing:
                    car.setup = setup
        elif packet_id == PacketId.CAR_TELEMETRY:
            for car, telemetry in zip(self.cars, data):
                self._on_telemetry(car, telemetry)
        elif packet_id == PacketId.CAR_STATUS:
            for car, status in zip(self.cars, data):
                car.status = status
        elif packet_id == PacketId.CAR_DAMAGE:
            for car, damage in zip(self.cars, data):
                car.damage = damage
        elif packet_id == PacketId.FINAL_CLASSIFICATION:
            self.classification = data
        elif packet_id == PacketId.LOBBY_INFO:
            self.lobby = data
        elif packet_id == PacketId.SESSION_HISTORY and data.car_index < MAX_CARS:
            self.cars[data.car_index].history = data
        elif packet_id == PacketId.TYRE_SETS and data["car_index"] < MAX_CARS:
            self.cars[data["car_index"]].tyre_sets = data
        elif packet_id == PacketId.MOTION_EX:
            self.motion_ex = data
        elif packet_id == PacketId.TIME_TRIAL:
            self.time_trial = data
        elif packet_id == PacketId.LAP_POSITIONS:
            for k, positions in enumerate(data["laps"]):
                self.lap_positions[data["lap_start"] + k] = positions

    def _on_session(self, session):
        self.session = session
        last = self.weather[-1] if self.weather else None
        now = (session.weather, session.track_temperature, session.air_temperature)
        if not last or (last["weather"], last["trackTemp"], last["airTemp"]) != now:
            self.weather.append({"time": self.time, "weather": now[0], "trackTemp": now[1], "airTemp": now[2]})

    def _on_lap(self, car, lap):
        if lap.result_status < 2:
            return
        previous = car.lap_data
        # la vuelta se cierra al pasar a la siguiente o al cruzar meta
        if previous and previous.result_status == 2 and (lap.current_lap_num > previous.current_lap_num or lap.result_status == 3):
            self._close_lap(car, previous, lap.last_lap_time_ms)
        if previous and lap.current_lap_num < previous.current_lap_num:
            for n in [n for n in car.laps if n >= lap.current_lap_num]:
                del car.laps[n]
            for n in [n for n in car.traces if n > lap.current_lap_num]:
                del car.traces[n]
        if lap.pit_status > 0:
            car.pitted = True
        car.lap_data = lap

    def _close_lap(self, car, previous, time):
        if not time:
            car.top_speed, car.pitted = 0, False
            return
        s1, s2 = previous.sector1_time_ms, previous.sector2_time_ms
        status, damage = car.status, car.damage
        car.laps[previous.current_lap_num] = {
            "lap": previous.current_lap_num, "time": time, "s1": s1, "s2": s2,
            "s3": max(0, time - s1 - s2) if s1 and s2 else 0,
            "valid": not previous.current_lap_invalid, "position": previous.car_position,
            "compound": int(status.visual_tyre_compound) if status else 0, "tyreAge": status.tyre_age_laps if status else 0,
            "fuel": rnd(status.fuel_in_tank, 2) if status else None, "ers": rnd(status.ers_store_energy) if status else None,
            "topSpeed": car.top_speed, "pit": car.pitted,
            "wear": rnd(sum(damage.tyres_wear) / 4, 1) if damage else None,
            "damage": {"wingFL": damage.front_left_wing_damage, "wingFR": damage.front_right_wing_damage,
                       "rearWing": damage.rear_wing_damage, "floor": damage.floor_damage, "engine": damage.engine_damage,
                       "gearbox": damage.gear_box_damage, "wearByWheel": [rnd(w, 1) for w in damage.tyres_wear]} if damage else None,
            "assists": self._assists(car), "closedAt": self.time,
        }
        car.top_speed, car.pitted = 0, False

    def _assists(self, car):
        if not car.status:
            return None
        out = {"tc": int(car.status.traction_control), "abs": car.status.abs}
        s = self.session
        if s and car is self.cars[self.player]:
            out.update(steer=s.steering_assist, brake=s.braking_assist, gearbox=s.gearbox_assist, line=s.dynamic_racing_line,
                       ers=s.ers_assist, drs=s.drs_assist, pit=s.pit_assist, pitRelease=s.pit_release_assist)
        return out

    def _on_telemetry(self, car, t):
        car.telemetry = t
        d = car.lap_data
        if not d or d.result_status != 2 or d.driver_status == 0 or d.lap_distance < 0:
            return
        car.top_speed = max(car.top_speed, t.speed)
        trace = car.traces.setdefault(d.current_lap_num, [])
        if trace and d.current_lap_time_ms - trace[-1][1] < TRACE_STEP_MS:
            return
        m = car.motion
        trace.append([rnd(d.lap_distance, 1), d.current_lap_time_ms, t.speed, rnd(t.throttle * 100), rnd(t.brake * 100),
                      rnd(t.steer * 100), t.gear, t.engine_rpm, t.drs,
                      rnd(m.world_position_x, 1) if m else 0, rnd(m.world_position_z, 1) if m else 0, self.time,
                      rnd(m.world_position_y, 1) if m else 0])

    def _on_event(self, code, details):
        if code == "BUTN":
            return
        if code == "FLBK":
            self._rewind(details["flashback_session_time"])
        car = next((details[k] for k in ("vehicle_idx", "overtaking_vehicle_idx", "vehicle1_idx") if k in details), None)
        other = next((details[k] for k in ("other_vehicle_idx", "being_overtaken_vehicle_idx", "vehicle2_idx") if k in details), None)
        lap = details.get("lap_num")
        if lap is None:
            data = self.cars[car].lap_data if car is not None and car < MAX_CARS else None
            lap = data.current_lap_num if data else max((c.lap_data.current_lap_num for c in self.cars if c.lap_data), default=0)
        self.events.append({"time": self.time, "lap": lap, "code": code, "car": car,
                            "other": None if other == 255 else other, "details": camel(details)})

    def _rewind(self, to):
        """Flashback: se descarta lo ocurrido después del instante al que se vuelve."""
        self.events = [e for e in self.events if e["time"] <= to or e["code"] == "FLBK"]
        self.weather = [w for w in self.weather if w["time"] <= to]
        for car in self.cars:
            car.laps = {n: lap for n, lap in car.laps.items() if lap["closedAt"] <= to}
            car.traces = {n: kept for n, trace in car.traces.items() if (kept := [s for s in trace if s[11] <= to])}
            car.lap_data = None

    # ---------- datos derivados ----------
    def _participant(self, i):
        if self.participants and i is not None and 0 <= i < len(self.participants):
            return self.participants[i]
        return _EMPTY

    def driver_name(self, i):
        if i is None:
            return ""
        p = self._participant(i)
        name = " ".join(p.name.replace("\u00a0", " ").split())
        if name == "Player":
            name = ""
        if p.ai_controlled and p.driver_id in DRIVERS:
            full = DRIVERS[p.driver_id]
            # la tabla solo vale si el nombre coincide: los mods reutilizan identificadores
            if not name or name.upper() == full.rsplit(" ", 1)[-1]:
                return full
        return name or ("Piloto" if p is not _EMPTY else f"Coche {i + 1}")

    def team_name(self, i):
        p = self._participant(i)
        if p is _EMPTY:
            return ""
        return TEAMS.get(p.team_id) or TEAMS_MOD_2009.get(p.team_id) or f"Equipo {p.team_id}"

    @property
    def is_time_trial(self):
        return bool(self.session) and (self.session.session_type == 18 or self.session.game_mode == 5)

    def app_type(self):
        if self.is_time_trial:
            return "Contrarreloj"
        t = self.session.session_type if self.session else 0
        if 1 <= t <= 4:
            return "Práctica"
        if 5 <= t <= 14:
            return "Clasificación"
        if 15 <= t <= 17:
            # el sprint llega como "carrera": se distingue porque el ganador suma 8 puntos
            winner = next((c for _, c in self.entries() if c["position"] == 1), None)
            return "Sprint" if winner and 0 < winner["points"] <= 8 else "Carrera"
        return "Otra"

    def entries(self):
        """[(coche, clasificación)] por posición. La contrarreloj no envía clasificación: se construye."""
        if self.is_time_trial and not self.classification:
            laps = self.laps_for(self.player)
            if not laps:
                return []
            timed = [lap for lap in laps if lap["valid"]] or laps
            return [(self.player, {"position": 1, "num_laps": len(laps), "grid_position": 0, "points": 0, "num_pit_stops": 0,
                                   "result_status": 3, "result_reason": 2, "best_lap_time_ms": min(x["time"] for x in timed),
                                   "total_race_time_s": sum(x["time"] for x in laps) / 1000, "penalties_time_s": 0,
                                   "num_penalties": 0, "tyre_stints_actual": [], "tyre_stints_visual": [], "tyre_stints_end_laps": []})]
        found = [(i, asdict(c)) for i, c in enumerate(self.classification or []) if c.position > 0 and c.result_status >= 2]
        return sorted(found, key=lambda e: e[1]["position"])

    @property
    def is_complete(self):
        return bool(self.session and self.participants and self.entries())

    def results(self):
        entries = self.entries()
        racing = self.app_type() in ("Carrera", "Sprint")
        lead = entries[0][1]
        total = lambda c: (c["total_race_time_s"] + c["penalties_time_s"]) * 1000
        out = []
        for i, c in entries:
            status = {2: "FIN", 3: "FIN", 5: "DSQ", 6: "NC"}.get(c["result_status"], "DNF")
            if not racing:
                time = (fmt_time(c["best_lap_time_ms"]) if c is lead else
                        fmt_gap(c["best_lap_time_ms"] - lead["best_lap_time_ms"]) if c["best_lap_time_ms"] else "")
            elif status != "FIN":
                time = status
            elif c is lead:
                time = fmt_time(total(c))
            elif c["num_laps"] < lead["num_laps"]:
                behind = lead["num_laps"] - c["num_laps"]
                time = f"+{behind} {'vuelta' if behind == 1 else 'vueltas'}"
            else:
                time = fmt_gap(total(c) - total(lead))
            out.append({"pos": c["position"], "driver": self.driver_name(i), "team": self.team_name(i),
                        "grid": c["grid_position"], "stops": c["num_pit_stops"], "best": fmt_time(c["best_lap_time_ms"]),
                        "bestMs": c["best_lap_time_ms"] or None, "time": time, "status": status, "points": c["points"],
                        "human": not self._participant(i).ai_controlled, "carIndex": i})
        return out

    def incidents(self):
        out = []
        for e in self.events:
            item = {"time": fmt_time(e["time"] * 1000), "lap": e["lap"], "driver": self.driver_name(e["car"]),
                    "team": self.team_name(e["car"]), "incident": "", "penalty": ""}
            details = e["details"]
            if e["code"] == "COLL":
                item["incident"] = f"Colisión con {self.driver_name(e['other'])}"
            elif e["code"] == "PENA" and details["penaltyType"] != 3:
                item["incident"] = lookup(INFRINGEMENTS, details["infringementType"], "Infracción")
                if e["other"] is not None:
                    item["incident"] += f" (con {self.driver_name(e['other'])})"
                item["penalty"] = (f"{details['time']} segundos" if details["penaltyType"] == 4
                                   else lookup(PENALTIES, details["penaltyType"], "Sanción"))
            elif e["code"] == "RTMT" and details["reason"] != 2:
                item["incident"] = lookup(RESULT_REASONS, details["reason"], "") or "Retirada"
                item["penalty"] = "DNF"
            else:
                continue
            out.append(item)
        return out

    def laps_for(self, i):
        car = self.cars[i]
        laps = dict(car.laps)
        # El historial de sesión es la fuente oficial de tiempos.
        history = car.history
        for n, h in enumerate(history.laps if history else [], start=1):
            if not h.lap_time_ms:
                continue
            position = self.lap_positions.get(n, [0] * MAX_CARS)[i] or None
            if not position and n == history.num_laps and self.classification and i < len(self.classification):
                position = self.classification[i].position
            base = {"position": position, "compound": 0, "tyreAge": None, "fuel": None, "ers": None, "topSpeed": None,
                    "pit": False, "wear": None, "damage": None, "assists": None}
            laps[n] = {**base, **laps.get(n, {}), "lap": n, "time": h.lap_time_ms, "s1": h.sector1_ms,
                       "s2": h.sector2_ms, "s3": h.sector3_ms, "valid": h.valid}
        return [laps[n] for n in sorted(laps)]

    def stints_for(self, i, classification, laps_done):
        history = self.cars[i].history
        if history and history.stints:
            raw = history.stints
        else:
            raw = list(zip(classification["tyre_stints_end_laps"], classification["tyre_stints_actual"],
                           classification["tyre_stints_visual"]))
        out, start = [], 1
        for k, (end, actual, visual) in enumerate(raw):
            end_lap = laps_done if end in (0, 255) else end
            out.append({"stint": k + 1, "startLap": start, "endLap": end_lap, "actual": int(actual), "visual": int(visual)})
            start = end_lap + 1
        return out

    def finalize(self):
        s = self.session
        gp, circuit = track_for(s.track_id, s.track_length)
        results = self.results()
        by_car = dict(self.entries())
        drivers = []
        for r in results:
            i = r["carIndex"]
            car, p, c = self.cars[i], self._participant(i), by_car[i]
            laps = self.laps_for(i)
            snapshots = {"status": as_json(car.status), "damage": as_json(car.damage), "telemetry": as_json(car.telemetry),
                         "motion": as_json(car.motion), "tyreSets": camel(car.tyre_sets) if car.tyre_sets else None}
            if i == self.player:
                snapshots["motionEx"] = self.motion_ex
            drivers.append({
                "carIndex": i,
                "participant": {"driver": r["driver"], "team": r["team"], "driverId": p.driver_id, "teamId": p.team_id,
                                "raceNumber": p.race_number, "nationality": p.nationality, "isPlayer": i == self.player,
                                "ai": p.ai_controlled, "data": as_json(p)},
                "classification": {**c, "reason": lookup(RESULT_REASONS, c["result_reason"], "")},
                "laps": laps,
                "stints": self.stints_for(i, c, c["num_laps"] or len(laps)),
                "setup": as_json(car.setup),
                "snapshots": snapshots,
                "traces": [{"lap": lap, "samples": [x[:11] + x[12:] for x in samples]} for lap, samples in car.traces.items()],
            })
        return {"uid": self.uid, "type": self.app_type(), "gp": gp, "circuit": circuit, "gameVersion": self.game_version,
                "packetFormat": self.packet_format, "session": camel(s.values), "results": results,
                "incidents": self.incidents(), "drivers": drivers, "events": self.events, "weather": self.weather,
                "lapPositions": [self.lap_positions.get(n) for n in range(max(self.lap_positions, default=-1) + 1)],
                "lobby": camel(self.lobby), "timeTrial": camel(self.time_trial)}

    def live_view(self):
        s = self.session
        cars = []
        ordered = sorted(((i, c) for i, c in enumerate(self.cars) if c.lap_data and c.lap_data.car_position > 0),
                         key=lambda e: e[1].lap_data.car_position)
        for i, car in ordered:
            d, h = car.lap_data, car.history
            best = h.laps[h.best_lap_time_lap_num - 1].lap_time_ms if h and 0 < h.best_lap_time_lap_num <= len(h.laps) else 0
            p = self._participant(i)
            cars.append({
                "pos": d.car_position, "driver": self.driver_name(i), "team": self.team_name(i),
                "human": bool(p) and not p.ai_controlled, "lap": d.current_lap_num, "last": fmt_time(d.last_lap_time_ms),
                "best": fmt_time(best), "gap": "" if d.car_position == 1 else fmt_gap(d.delta_to_leader_ms),
                "compound": int(car.status.visual_tyre_compound) if car.status else 0,
                "tyreAge": car.status.tyre_age_laps if car.status else None, "stops": d.num_pit_stops,
                "inPit": d.pit_status > 0, "penalties": d.penalties_s, "out": d.result_status in (4, 7),
            })
        shown = ("FTLP", "PENA", "RTMT", "SCAR", "RDFL", "CHQF", "COLL")
        recent = [e for e in self.events if e["code"] in shown][-6:][::-1]
        return {
            "uid": self.uid,
            "session": {"gp": track_for(s.track_id, s.track_length)[0], "sessionType": s.session_type,
                        "totalLaps": s.total_laps, "weather": s.weather, "trackTemp": s.track_temperature,
                        "airTemp": s.air_temperature, "safetyCar": s.safety_car_status, "timeLeft": s.session_time_left} if s else None,
            "cars": cars,
            "events": [{"code": e["code"], "lap": e["lap"], "driver": self.driver_name(e["car"])} for e in recent],
        }
