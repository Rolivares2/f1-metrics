import struct
from pathlib import Path

from constants import PacketId
from parser_handler import PACKET_SIZES, decode
from parsers import car_damage, car_setup, car_status, car_telemetry, final_classification, lap_data, motion, participants
from parsers.header import HEADER_SIZE
from app.csv_import import date_from_filename, lap_to_ms, parse_session_csv
from app.db import Repo, hash_text
from app.standings import build_standings
from app.store import TelemetryStore
from app.telemetry import TelemetryService

FIXTURE = Path(__file__).parent / "fixtures" / "session_results_01012026_1200.csv"


def packet(packet_id, body=b"", uid=1):
    header = struct.pack("<HBBBBBQfIIBB", 2025, 25, 1, 0, 1, packet_id, uid, 1.0, 1, 1, 0, 255)
    return header + body.ljust(PACKET_SIZES[packet_id] - HEADER_SIZE, b"\x00")


def test_tamanos_de_los_parsers_cuadran_con_la_especificacion():
    cars = lambda size, extra=0: HEADER_SIZE + 22 * size + extra
    assert HEADER_SIZE == 29
    assert cars(motion.CAR_SIZE) == PACKET_SIZES[PacketId.MOTION]
    assert cars(lap_data.LAP_SIZE, 2) == PACKET_SIZES[PacketId.LAP_DATA]
    assert cars(car_setup.SETUP_SIZE, 4) == PACKET_SIZES[PacketId.CAR_SETUPS]
    assert cars(car_telemetry.CAR_SIZE, 3) == PACKET_SIZES[PacketId.CAR_TELEMETRY]
    assert cars(car_status.STATUS_SIZE) == PACKET_SIZES[PacketId.CAR_STATUS]
    assert cars(car_damage.CAR_SIZE) == PACKET_SIZES[PacketId.CAR_DAMAGE]
    assert cars(participants.CAR_SIZE, 1) == PACKET_SIZES[PacketId.PARTICIPANTS]
    assert cars(final_classification.CAR_SIZE, 1) == PACKET_SIZES[PacketId.FINAL_CLASSIFICATION]


def test_todos_los_paquetes_se_decodifican_y_lo_invalido_se_rechaza():
    for packet_id in PacketId:
        assert decode(packet(packet_id)) is not None, packet_id
    assert decode(packet(PacketId.MOTION)[:-1]) is None
    assert decode(b"\x00" * 10) is None


def test_csv_resultados_e_incidentes():
    parsed = parse_session_csv(FIXTURE.read_text(encoding="utf-8"))
    assert len(parsed["results"]) == 20 and len(parsed["incidents"]) == 14
    assert parsed["type"] == "Carrera"
    human = parsed["results"][5]
    assert (human["driver"], human["human"], human["bestMs"]) == ("♥ Jugador", True, 81216)
    assert lap_to_ms("1:23,272") == 83272
    assert date_from_filename(FIXTURE.name) == "2026-01-01T12:00:00"


def test_temporada_con_csv_y_alias():
    repo = Repo(":memory:")
    season = repo.create_season("T1")
    text = FIXTURE.read_text(encoding="utf-8")
    parsed = parse_session_csv(text)
    repo.insert_session(season, parsed["type"], hash_text(text), FIXTURE.name, "2026-01-01T12:00:00",
                        parsed["results"], parsed["incidents"])
    assert repo.has_hash(season, hash_text(text))
    repo.set_alias(season, "Piloto", "Otro nombre")
    data = repo.season_data(season)
    table = build_standings(data["rounds"], data["aliases"])
    assert table["drivers"][0]["name"] == "Lando NORRIS"
    assert any(d["name"] == "Otro nombre" and d["total"] == 1 for d in table["drivers"])


def test_una_sesion_udp_se_guarda_una_sola_vez():
    repo = Repo(":memory:")
    season = repo.create_season("T1")
    service = TelemetryService(TelemetryStore(repo), save_delay=999)

    session = struct.pack("<BbbBHBb", 0, 30, 22, 5, 3300, 15, 5)
    people = bytes([3]) + b"".join(
        struct.pack("<7B32s2BHBB12B", 1, driver, 0, team, 0, number, 1, name, 1, 0, 0, 1, 0, *[0] * 12)
        for driver, team, number, name in ((54, 8, 4, b"NORRIS"), (112, 8, 81, b"PIASTRI"), (9, 2, 1, b"VERSTAPPEN")))
    final = bytes([3]) + b"".join(
        struct.pack("<7BIdBBB24B", pos, 5, pos, points, 0, 3, 2, 80000 + pos, 400.0 + pos, 0, 0, 0, *[0] * 24)
        for pos, points in ((1, 25), (2, 18), (3, 15)))

    for _ in range(2):  # la pantalla de resultados repite la clasificación
        service.handle(packet(PacketId.SESSION, session, uid=7))
        service.handle(packet(PacketId.PARTICIPANTS, people, uid=7))
        service.handle(packet(PacketId.FINAL_CLASSIFICATION, final, uid=7))
        service.flush()

    rounds = repo.season_data(season)["rounds"]
    assert len(rounds) == 1 and rounds[0]["name"] == "GP de Mónaco"
    assert [r["driver"] for r in rounds[0]["sessions"][0]["results"]] == ["Lando NORRIS", "Oscar PIASTRI", "Max VERSTAPPEN"]


def test_coches_con_indice_mayor_que_los_activos_y_mods_con_ids_propios():
    """Caso real (mod de 2009): el juego anuncia 18 participantes pero corren 20 coches."""
    repo = Repo(":memory:")
    season = repo.create_season("T1")
    service = TelemetryService(TelemetryStore(repo), save_delay=999)

    session = struct.pack("<BbbBHBb", 0, 30, 22, 29, 3300, 15, 0)
    cars = [(255, 13, b"Jugador", 0), (239, 15, b"BUTTON", 1), (249, 16, b"VETTEL", 1), (251, 18, b"BUEMI", 1)]
    people = bytes([2]) + b"".join(  # numActiveCars = 2, pero hay 4 coches con datos
        struct.pack("<7B32s2BHBB12B", ai, driver, 0, team, 0, number, 1, name, 1, 0, 0, 1, 0, *[0] * 12)
        for number, (driver, team, name, ai) in enumerate(cars))
    people += b"\x00" * 57 * 18
    final = bytes([4]) + b"".join(
        struct.pack("<7BIdBBB24B", pos, 5, pos, 10 - pos, 0, 3, 2, 80000 + pos, 400.0 + pos, 0, 0, 0, *[0] * 24)
        for pos in (3, 1, 2, 4))

    service.handle(packet(PacketId.SESSION, session, uid=9))
    service.handle(packet(PacketId.PARTICIPANTS, people, uid=9))
    service.handle(packet(PacketId.FINAL_CLASSIFICATION, final, uid=9))
    service.flush()

    assert service.stats["warning"] is None
    results = repo.season_data(season)["rounds"][0]["sessions"][0]["results"]
    assert [(r["driver"], r["team"], r["human"]) for r in results] == [
        ("BUTTON", "Brawn GP", False), ("VETTEL", "Red Bull", False), ("Jugador", "Renault", True), ("BUEMI", "Toro Rosso", False)]


def test_el_sprint_se_distingue_de_una_carrera_con_los_puntos_de_2009():
    text = FIXTURE.read_text(encoding="utf-8").replace('"25","IA"', '"10","IA"', 1)
    assert parse_session_csv(text)["type"] == "Carrera"


def test_pista_desconocida_de_un_mod_se_reconoce_por_su_longitud():
    from app.names import track_for
    assert track_for(5, 3337)[0] == "GP de Mónaco"
    assert track_for(-1, 5551) == ("GP de Malasia", "Sepang")
    assert track_for(-1, 1234)[0] == "Circuito desconocido"
