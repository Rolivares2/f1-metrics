import struct
from dataclasses import dataclass

from parsers.header import HEADER_SIZE

_CAR = struct.Struct("<4f4B4B4B18B")
CAR_SIZE = _CAR.size
assert CAR_SIZE == 46

_PERCENTAGES = (
    "front_left_wing_damage front_right_wing_damage rear_wing_damage floor_damage diffuser_damage sidepod_damage "
    "drs_fault ers_fault gear_box_damage engine_damage engine_mguh_wear engine_es_wear engine_ce_wear "
    "engine_ice_wear engine_mguk_wear engine_tc_wear engine_blown engine_seized"
).split()


@dataclass
class CarDamage:
    tyres_wear: list  # RL, RR, FL, FR
    tyres_damage: list
    brakes_damage: list
    tyre_blisters: list
    front_left_wing_damage: int
    front_right_wing_damage: int
    rear_wing_damage: int
    floor_damage: int
    diffuser_damage: int
    sidepod_damage: int
    drs_fault: int
    ers_fault: int
    gear_box_damage: int
    engine_damage: int
    engine_mguh_wear: int
    engine_es_wear: int
    engine_ce_wear: int
    engine_ice_wear: int
    engine_mguk_wear: int
    engine_tc_wear: int
    engine_blown: int
    engine_seized: int


def parse_car_damage(data: bytes, car_index: int) -> CarDamage:
    v = _CAR.unpack_from(data, HEADER_SIZE + car_index * CAR_SIZE)
    return CarDamage(list(v[0:4]), list(v[4:8]), list(v[8:12]), list(v[12:16]), **dict(zip(_PERCENTAGES, v[16:])))
