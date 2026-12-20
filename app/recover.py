"""Recupera una sesión de una grabación en bruto cuando falta la clasificación final.

Si la app se cerró antes de la pantalla de resultados, la grabación conserva el estado final de
cada coche (posición, vueltas, paradas, historial de vueltas). Con eso se reconstruye una
clasificación; los puntos no los envía el juego en ese caso, así que se calculan con un reparto
indicado por el usuario.
"""
import gzip
import struct
import zlib
from pathlib import Path

from constants import ResultReason, ResultStatus
from parser_handler import decode
from parsers.final_classification import FinalClassification
from app.accumulator import MAX_CARS, SessionAccumulator, fmt_gap, fmt_time

FINISHED = {ResultStatus.FINISHED, ResultStatus.ACTIVE}
CLASSIFIED_SHARE = 0.9  # como en la F1: hay que completar el 90 % de la distancia


def frames(path):
    """Datagramas de una grabación, aunque el archivo esté cortado por el final."""
    with gzip.open(path, "rb") as handle:
        try:
            while True:
                head = handle.read(2)
                if len(head) < 2:
                    return
                (size,) = struct.unpack("<H", head)
                data = handle.read(size)
                if len(data) < size:
                    return
                yield data
        except (EOFError, zlib.error, OSError):
            return  # el archivo no se cerró bien: se usa lo que hay


def replay(path):
    """Acumulador con todo lo que contiene la grabación."""
    acc = None
    for data in frames(path):
        decoded = decode(data)
        if decoded is None:
            continue
        header, packet_id, payload = decoded
        if header.session_uid == 0:
            continue
        if acc is None:
            acc = SessionAccumulator(header)
        elif acc.uid != str(header.session_uid):
            break  # una grabación es una sola sesión
        acc.add(header, packet_id, payload)
    return acc


def classification_from_laps(acc, points):
    """Reconstruye la clasificación final a partir del último estado de cada coche."""
    laps_of_race = max((c.lap_data.current_lap_num for c in acc.cars if c.lap_data), default=0)
    entries = []
    for index, car in enumerate(acc.cars):
        lap = car.lap_data
        if lap is None or lap.car_position == 0 or lap.result_status < 2:
            continue
        history = car.history
        done = history.num_laps if history else lap.current_lap_num
        times = [x.lap_time_ms for x in history.laps if x.lap_time_ms] if history else []
        best = min((x.lap_time_ms for x in history.laps if x.valid and x.lap_time_ms), default=0) if history else 0
        finished = lap.result_status == ResultStatus.FINISHED
        entries.append((index, lap, done, sum(times) / 1000, best, finished))
        lap.lap_data_complete = bool(history) and len(times) == done

    entries.sort(key=lambda e: e[1].car_position)
    # El último giro de cada coche suele faltar en el historial (era lo que se enviaba al final),
    # así que el tiempo total solo se conoce para el líder; para el resto vale el hueco al líder
    # que calculó el juego al cruzar meta, cuando existe.
    leader = entries[0] if entries else None
    leader_total = leader[3] if leader and leader[2] == laps_of_race and leader[1].lap_data_complete else 0
    table, acc.recovered_times = {}, {}
    # En LapData la parrilla llega contando desde 0; la clasificación final la cuenta desde 1.
    grids = sorted(e[1].grid_position for e in entries)
    base = 1 if grids and grids == list(range(len(grids))) else 0
    for index, lap, done, total, best, finished in entries:
        gap = lap.delta_to_leader_ms if lap.car_position > 1 and lap.delta_to_leader_ms > 0 else None
        exact = (lap.car_position == 1 and leader_total) or (gap is not None and leader_total)
        acc.recovered_times[index] = (
            fmt_time(leader_total * 1000) if lap.car_position == 1 and leader_total
            else fmt_gap(gap) if gap is not None and leader_total else "")
        classified = finished or done >= CLASSIFIED_SHARE * laps_of_race
        scoring = finished and lap.car_position <= len(points)
        table[index] = FinalClassification(
            position=lap.car_position, num_laps=done, grid_position=lap.grid_position + base,
            points=points[lap.car_position - 1] if scoring else 0, num_pit_stops=lap.num_pit_stops,
            result_status=ResultStatus.FINISHED if finished else (ResultStatus.NOT_CLASSIFIED if not classified else ResultStatus.DID_NOT_FINISH),
            result_reason=ResultReason.FINISHED if finished else ResultReason.RETIRED,
            best_lap_time_ms=best, total_race_time_s=(leader_total + (gap or 0) / 1000) if exact else 0.0, penalties_time_s=lap.penalties_s, num_penalties=0,
            tyre_stints_actual=[], tyre_stints_visual=[], tyre_stints_end_laps=[])
    empty = FinalClassification(0, 0, 0, 0, 0, ResultStatus.INVALID, ResultReason.INVALID, 0, 0.0, 0, 0, [], [], [])
    acc.classification = [table.get(i, empty) for i in range(MAX_CARS)]
    return acc


def apply_times(record, acc):
    """Sustituye la columna de tiempo por los datos fiables (o la deja en blanco)."""
    for row in record["results"]:
        if row["status"] != "FIN" or row["time"].endswith(("vuelta", "vueltas")):
            continue
        row["time"] = acc.recovered_times.get(row["carIndex"], "")
    return record


def recover(path, points):
    acc = replay(Path(path))
    if acc is None or not acc.session or not acc.participants:
        raise ValueError("La grabación no contiene una sesión completa")
    if acc.classification is not None:
        raise ValueError("La grabación ya incluye la clasificación final: no hace falta recuperarla")
    classification_from_laps(acc, points)
    if not acc.is_complete:
        raise ValueError("No hay datos de vueltas suficientes para reconstruir la clasificación")
    return acc
