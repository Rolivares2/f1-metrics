"""CSV de resultados de F1 25: bloque de resultados y bloque de incidentes, con coma decimal."""
import csv
import io
import re

SESSION_TYPES = ["Carrera", "Sprint", "Clasificación", "Práctica", "Contrarreloj", "Otra"]
SCORING_TYPES = {"Carrera", "Sprint"}

_RESULT_COLS = {"pos": "pos", "piloto": "driver", "equipo": "team", "salida": "grid", "paradas": "stops",
                "mejor tiempo": "best", "tiempo": "time", "pts": "points", "tipo de piloto": "driver_type"}
_INCIDENT_COLS = {"tiempo": "time", "vuelta": "lap", "piloto": "driver", "equipo": "team",
                  "incidente": "incident", "penalización": "penalty"}


def clean(text):
    # el juego usa espacios duros en algunos nombres
    return " ".join(text.replace("\u00a0", " ").split())


def lap_to_ms(text):
    match = re.fullmatch(r"(?:(\d+):)?(\d+)[,.](\d+)", (text or "").strip())
    if not match:
        return None
    minutes, seconds, fraction = match.groups()
    return round((int(minutes or 0) * 60 + int(seconds) + float("0." + fraction)) * 1000)


def date_from_filename(name):
    match = re.search(r"(\d{2})(\d{2})(\d{4})_(\d{2})(\d{2})", name or "")
    if not match:
        return None
    day, month, year, hour, minute = match.groups()
    return f"{year}-{month}-{day}T{hour}:{minute}:00"


def _to_int(value, default=0):
    match = re.match(r"\s*-?\d+", value or "")
    return int(match.group()) if match else default


def _sections(text):
    section = []
    for row in csv.reader(io.StringIO(text.lstrip("\ufeff"))):
        if not any(cell.strip() for cell in row):
            if section:
                yield section
            section = []
        else:
            section.append(row)
    if section:
        yield section


def _rows(section, columns):
    header = [columns.get(h.strip().lower().replace(".", "")) for h in section[0]]
    return [{key: clean(cell) for key, cell in zip(header, row) if key} for row in section[1:]]


def parse_session_csv(text):
    sections = list(_sections(text))
    has = lambda section, word: any(h.strip().lower().replace(".", "") == word for h in section[0])
    results_section = next((s for s in sections if has(s, "pos")), None)
    if results_section is None:
        raise ValueError('No encuentro la tabla de resultados (columna "Pos.") en el CSV.')

    results = []
    for row in _rows(results_section, _RESULT_COLS):
        if not row.get("driver"):
            continue
        time = row.get("time", "")
        status = re.match(r"(DNF|DSQ|DNS|DQ)\b", time, re.I)
        results.append({
            "pos": _to_int(row.get("pos")), "driver": row["driver"], "team": row.get("team", ""),
            "grid": _to_int(row.get("grid")), "stops": _to_int(row.get("stops")), "best": row.get("best", ""),
            "bestMs": lap_to_ms(row.get("best")), "time": time,
            "status": status.group(1).upper().replace("DQ", "DSQ") if status else "FIN",
            "points": _to_int(row.get("points")), "human": row.get("driver_type", "").upper() != "IA",
        })
    if not results:
        raise ValueError("La tabla de resultados está vacía.")
    results.sort(key=lambda r: r["pos"])

    incident_section = next((s for s in sections if s is not results_section and has(s, "incidente")), None)
    incidents = []
    if incident_section:
        for row in _rows(incident_section, _INCIDENT_COLS):
            if row.get("driver") or row.get("incident"):
                incidents.append({"time": row.get("time", ""), "lap": _to_int(row.get("lap")), "driver": row.get("driver", ""),
                                  "team": row.get("team", ""), "incident": row.get("incident", ""), "penalty": row.get("penalty", "")})

    winner = next((r for r in results if r["pos"] == 1), None)
    if not winner or not sum(r["points"] for r in results):
        session_type = "Otra"
    else:
        session_type = "Sprint" if winner["points"] <= 10 else "Carrera"
    return {"results": results, "incidents": incidents, "type": session_type}
