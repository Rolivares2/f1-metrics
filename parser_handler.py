
import struct

from constants import PacketId
from parsers.header import parse_header
from parsers.lap_data import parse_lap_data
from parsers.car_setup import parse_car_setup
from parsers.car_telemetry import parse_car_telemetry
from parsers.car_status import parse_car_status
from parsers.participants import parse_participants
from parsers.final_classification import parse_final_classification
from parsers.motion import parse_motion
from parsers.car_damage import parse_car_damage
from parsers.session import parse_session
from parsers.event import parse_event
from parsers.session_history import parse_session_history
from parsers.extras import (parse_tyre_sets, parse_lap_positions, parse_lobby_info,
                            parse_motion_ex, parse_time_trial)

PACKET_FORMAT = 2025
MAX_CARS = 22

# tamaño exacto de cada paquete según la especificación
PACKET_SIZES = {
    PacketId.MOTION: 1349, PacketId.SESSION: 753, PacketId.LAP_DATA: 1285, PacketId.EVENT: 45,
    PacketId.PARTICIPANTS: 1284, PacketId.CAR_SETUPS: 1133, PacketId.CAR_TELEMETRY: 1352,
    PacketId.CAR_STATUS: 1239, PacketId.FINAL_CLASSIFICATION: 1042, PacketId.LOBBY_INFO: 954,
    PacketId.CAR_DAMAGE: 1041, PacketId.SESSION_HISTORY: 1460, PacketId.TYRE_SETS: 231,
    PacketId.MOTION_EX: 273, PacketId.TIME_TRIAL: 101, PacketId.LAP_POSITIONS: 1131,
}

PER_CAR_PARSERS = {
    PacketId.MOTION: parse_motion,
    PacketId.LAP_DATA: parse_lap_data,
    PacketId.CAR_SETUPS: parse_car_setup,
    PacketId.CAR_TELEMETRY: parse_car_telemetry,
    PacketId.CAR_STATUS: parse_car_status,
    PacketId.CAR_DAMAGE: parse_car_damage,
}

WHOLE_PACKET_PARSERS = {
    PacketId.SESSION: parse_session,
    PacketId.EVENT: parse_event,
    PacketId.PARTICIPANTS: parse_participants,
    PacketId.FINAL_CLASSIFICATION: parse_final_classification,
    PacketId.LOBBY_INFO: parse_lobby_info,
    PacketId.SESSION_HISTORY: parse_session_history,
    PacketId.TYRE_SETS: parse_tyre_sets,
    PacketId.MOTION_EX: parse_motion_ex,
    PacketId.TIME_TRIAL: parse_time_trial,
    PacketId.LAP_POSITIONS: parse_lap_positions,
}


def decode(data: bytes):
    """(header, packet_id, payload) o None si el datagrama no es un paquete 2025 válido."""
    try:
        header = parse_header(data)
    except struct.error:
        return None
    if header.packet_format != PACKET_FORMAT:
        return None

    try:
        packet_id = PacketId(header.packet_id)
    except ValueError:
        return None
    if len(data) != PACKET_SIZES[packet_id]:
        return None

    try:
        if packet_id in PER_CAR_PARSERS:
            parser = PER_CAR_PARSERS[packet_id]
            result = [parser(data, car) for car in range(MAX_CARS)]
        else:
            result = WHOLE_PACKET_PARSERS[packet_id](data)
    except (struct.error, ValueError):
        return None
    return header, packet_id, result


def parser_handler(data: bytes):
    decoded = decode(data)
    return None if decoded is None else decoded[1:]
