import struct
from dataclasses import dataclass

from parsers.header import HEADER_SIZE

_START = struct.Struct("<7B")
_LAP = struct.Struct("<IHBHBHBB")
_STINT = struct.Struct("<BBB")
MAX_LAPS, MAX_STINTS = 100, 8


@dataclass
class LapHistory:
    lap_time_ms: int
    sector1_ms: int
    sector2_ms: int
    sector3_ms: int
    valid: bool


@dataclass
class SessionHistory:
    car_index: int
    num_laps: int
    best_lap_time_lap_num: int
    laps: list
    stints: list  # (end_lap, actual, visual)


def parse_session_history(data: bytes) -> SessionHistory:
    car, num_laps, num_stints, best, *_ = _START.unpack_from(data, HEADER_SIZE)
    offset = HEADER_SIZE + _START.size
    laps = []
    for i in range(min(num_laps, MAX_LAPS)):
        time, s1, m1, s2, m2, s3, m3, flags = _LAP.unpack_from(data, offset + i * _LAP.size)
        laps.append(LapHistory(time, s1 + m1 * 60_000, s2 + m2 * 60_000, s3 + m3 * 60_000, bool(flags & 1)))
    offset += MAX_LAPS * _LAP.size
    stints = [_STINT.unpack_from(data, offset + i * _STINT.size) for i in range(min(num_stints, MAX_STINTS))]
    return SessionHistory(car, num_laps, best, laps, stints)
