import struct
from dataclasses import dataclass

from parsers.header import HEADER_SIZE

# código -> (formato, campos). Los códigos sin detalles no aparecen.
_DETAILS = {
    "FTLP": ("<Bf", "vehicle_idx lap_time"),
    "RTMT": ("<BB", "vehicle_idx reason"),
    "DRSD": ("<B", "reason"),
    "TMPT": ("<B", "vehicle_idx"),
    "RCWN": ("<B", "vehicle_idx"),
    "PENA": ("<7B", "penalty_type infringement_type vehicle_idx other_vehicle_idx time lap_num places_gained"),
    "SPTP": ("<BfBBBf", "vehicle_idx speed is_overall_fastest_in_session is_driver_fastest_in_session "
                        "fastest_vehicle_idx_in_session fastest_speed_in_session"),
    "STLG": ("<B", "num_lights"),
    "DTSV": ("<B", "vehicle_idx"),
    "SGSV": ("<Bf", "vehicle_idx stop_time"),
    "FLBK": ("<If", "flashback_frame_identifier flashback_session_time"),
    "BUTN": ("<I", "button_status"),
    "OVTK": ("<BB", "overtaking_vehicle_idx being_overtaken_vehicle_idx"),
    "SCAR": ("<BB", "safety_car_type event_type"),
    "COLL": ("<BB", "vehicle1_idx vehicle2_idx"),
}


@dataclass
class Event:
    code: str
    details: dict


def parse_event(data: bytes) -> Event:
    code = data[HEADER_SIZE:HEADER_SIZE + 4].decode("latin-1")
    details = {}
    if code in _DETAILS:
        fmt, names = _DETAILS[code]
        details = dict(zip(names.split(), struct.unpack_from(fmt, data, HEADER_SIZE + 4)))
    return Event(code, details)
