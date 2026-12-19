import struct
from dataclasses import dataclass

from parsers.header import HEADER_SIZE

# Los bloques repetidos (zonas de comisarios y previsión) se leen aparte.
_START = struct.Struct("<BbbBHBbBHHBBBBBB")
_ZONE = struct.Struct("<fb")
_MIDDLE = struct.Struct("<BBB")
_FORECAST = struct.Struct("<BBBbbbbB")
_END = struct.Struct("<BBIII14BI32BB12Bff")
NUM_ZONES, NUM_FORECASTS = 21, 64

_START_FIELDS = (
    "weather track_temperature air_temperature total_laps track_length session_type track_id formula "
    "session_time_left session_duration pit_speed_limit game_paused is_spectating spectator_car_index "
    "sli_pro_native_support num_marshal_zones"
).split()
_FORECAST_FIELDS = (
    "session_type time_offset weather track_temperature track_temperature_change "
    "air_temperature air_temperature_change rain_percentage"
).split()
_ASSISTS = (
    "pit_stop_window_ideal_lap pit_stop_window_latest_lap pit_stop_rejoin_position steering_assist braking_assist "
    "gearbox_assist pit_assist pit_release_assist ers_assist drs_assist dynamic_racing_line "
    "dynamic_racing_line_type game_mode rule_set"
).split()
_RULES = (
    "session_length speed_units_lead_player temperature_units_lead_player speed_units_secondary_player "
    "temperature_units_secondary_player num_safety_car_periods num_virtual_safety_car_periods num_red_flag_periods "
    "equal_car_performance recovery_mode flashback_limit surface_type low_fuel_mode race_starts tyre_temperature "
    "pit_lane_tyre_sim car_damage car_damage_rate collisions collisions_off_for_first_lap_only mp_unsafe_pit_release "
    "mp_off_for_griefing corner_cutting_stringency parc_ferme_rules pit_stop_experience safety_car "
    "safety_car_experience formation_lap formation_lap_experience red_flags affects_licence_level_solo "
    "affects_licence_level_mp"
).split()


@dataclass
class Session:
    values: dict  # todos los campos, con su nombre

    def __getattr__(self, name):
        try:
            return self.__dict__["values"][name]
        except KeyError:
            raise AttributeError(name) from None


def parse_session(data: bytes) -> Session:
    offset = HEADER_SIZE
    values = dict(zip(_START_FIELDS, _START.unpack_from(data, offset)))
    offset += _START.size

    zones = [_ZONE.unpack_from(data, offset + i * _ZONE.size) for i in range(NUM_ZONES)]
    offset += NUM_ZONES * _ZONE.size
    values["marshal_zones"] = [{"zone_start": s, "zone_flag": f} for s, f in zones[: values["num_marshal_zones"]]]

    values["safety_car_status"], values["network_game"], count = _MIDDLE.unpack_from(data, offset)
    offset += _MIDDLE.size
    values["num_weather_forecast_samples"] = count
    values["weather_forecast_samples"] = [
        dict(zip(_FORECAST_FIELDS, _FORECAST.unpack_from(data, offset + i * _FORECAST.size)))
        for i in range(min(count, NUM_FORECASTS))
    ]
    offset += NUM_FORECASTS * _FORECAST.size

    v = _END.unpack_from(data, offset)
    values["forecast_accuracy"], values["ai_difficulty"] = v[0], v[1]
    values["season_link_identifier"], values["weekend_link_identifier"], values["session_link_identifier"] = v[2:5]
    values.update(zip(_ASSISTS, v[5:19]))
    values["time_of_day"] = v[19]
    values.update(zip(_RULES, v[20:52]))
    values["num_sessions_in_weekend"] = v[52]
    values["weekend_structure"] = list(v[53:65])
    values["sector2_lap_distance_start"], values["sector3_lap_distance_start"] = v[65], v[66]
    return Session(values)
