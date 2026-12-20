"""Paquetes menores: juegos de neumáticos, posiciones por vuelta, lobby, movimiento extendido y contrarreloj."""
import struct

from parsers.header import HEADER_SIZE

MAX_CARS = 22
_TYRE_SET = struct.Struct("<7BhB")
_LOBBY = struct.Struct("<4B32sBBBHB")
_MOTION_EX = struct.Struct("<61f")
_TT = struct.Struct("<BBIIIIBBBBBB")


def parse_tyre_sets(data: bytes) -> dict:
    car = data[HEADER_SIZE]
    names = "actual visual wear available recommended_session life_span usable_life lap_delta_time fitted".split()
    sets = [dict(zip(names, _TYRE_SET.unpack_from(data, HEADER_SIZE + 1 + i * _TYRE_SET.size))) for i in range(20)]
    return {"car_index": car, "fitted_idx": data[HEADER_SIZE + 1 + 20 * _TYRE_SET.size], "sets": sets}


def parse_lap_positions(data: bytes) -> dict:
    num_laps, lap_start = data[HEADER_SIZE], data[HEADER_SIZE + 1]
    base = HEADER_SIZE + 2
    laps = [list(data[base + i * MAX_CARS: base + (i + 1) * MAX_CARS]) for i in range(min(num_laps, 50))]
    return {"lap_start": lap_start, "laps": laps}


def parse_lobby_info(data: bytes) -> list:
    players = []
    for i in range(min(data[HEADER_SIZE], MAX_CARS)):
        v = _LOBBY.unpack_from(data, HEADER_SIZE + 1 + i * _LOBBY.size)
        players.append({"ai_controlled": v[0], "team_id": v[1], "nationality": v[2], "platform": v[3],
                        "name": v[4].split(b"\x00")[0].decode("utf-8", errors="replace"), "car_number": v[5],
                        "ready_status": v[9]})
    return players


def parse_motion_ex(data: bytes) -> list:
    return list(_MOTION_EX.unpack_from(data, HEADER_SIZE))


def parse_time_trial(data: bytes) -> dict:
    names = ("car_idx team_id lap_time_ms sector1_ms sector2_ms sector3_ms traction_control gearbox_assist "
             "anti_lock_brakes equal_performance custom_setup valid").split()
    return {key: dict(zip(names, _TT.unpack_from(data, HEADER_SIZE + i * _TT.size)))
            for i, key in enumerate(("session_best", "personal_best", "rival"))}
