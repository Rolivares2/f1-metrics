import struct
from dataclasses import dataclass

from parsers.header import HEADER_SIZE

_CAR = struct.Struct("<ffffffhhhhhhffffff")
CAR_SIZE = _CAR.size
assert CAR_SIZE == 60


@dataclass
class CarMotion:
    world_position_x: float
    world_position_y: float
    world_position_z: float
    world_velocity_x: float
    world_velocity_y: float
    world_velocity_z: float
    forward_dir_x: int
    forward_dir_y: int
    forward_dir_z: int
    right_dir_x: int
    right_dir_y: int
    right_dir_z: int
    g_force_lateral: float
    g_force_longitudinal: float
    g_force_vertical: float
    yaw: float
    pitch: float
    roll: float


def parse_motion(data: bytes, car_index: int) -> CarMotion:
    return CarMotion(*_CAR.unpack_from(data, HEADER_SIZE + car_index * CAR_SIZE))
