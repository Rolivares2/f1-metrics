import struct
from pathlib import Path
from types import SimpleNamespace

from constants import PacketId
from parser_handler import PACKET_SIZES, decode
from parsers import car_damage, car_setup, car_status, car_telemetry, final_classification, lap_data, motion, participants
from parsers.header import HEADER_SIZE
from app.accumulator import SessionAccumulator, trace_columns
from app.csv_import import date_from_filename, lap_to_ms, parse_session_csv
from app.db import Repo, hash_text
from app.points import points_for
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


def test_las_trazas_guardan_la_altura_y_las_antiguas_siguen_leyéndose():
    car = SimpleNamespace(
        lap_data=SimpleNamespace(result_status=2, driver_status=4, lap_distance=120.04, current_lap_num=3, current_lap_time_ms=8000),
        telemetry=None, top_speed=0, traces={},
        motion=SimpleNamespace(world_position_x=410.26, world_position_y=23.44, world_position_z=-88.1),
    )
    telemetry = SimpleNamespace(speed=250, throttle=1.0, brake=0.0, steer=-0.2, gear=7, engine_rpm=11000, drs=0)
    SessionAccumulator._on_telemetry(SimpleNamespace(time=42.5), car, telemetry)

    row = car.traces[3][0]
    assert row[11] == 42.5 and row[12] == 23.4          # reloj de la sesión y, al final, la altura
    saved = row[:11] + row[12:]                          # lo que se guarda: sin el reloj
    names = trace_columns(len(saved))
    assert names[-1] == "y" and saved[-1] == 23.4
    assert saved[names.index("x")] == 410.3 and saved[names.index("z")] == -88.1
    assert trace_columns(11)[-1] == "z"                  # las trazas anteriores no tienen altura


def test_una_temporada_puede_puntuar_con_el_reglamento_de_2009_y_volver_atras():
    repo = Repo(":memory:")
    season = repo.create_season("2009")
    service = TelemetryService(TelemetryStore(repo), save_delay=999)
    session = struct.pack("<BbbBHBb", 0, 30, 22, 5, 3300, 15, 5)
    people = bytes([2]) + b"".join(
        struct.pack("<7B32s2BHBB12B", 1, driver, 0, team, 0, number, 1, name, 1, 0, 0, 1, 0, *[0] * 12)
        for driver, team, number, name in ((54, 8, 4, b"NORRIS"), (9, 2, 1, b"VERSTAPPEN")))
    final = bytes([2]) + b"".join(
        struct.pack("<7BIdBBB24B", pos, 5, pos, points, 0, 3, 2, 80000 + pos, 400.0 + pos, 0, 0, 0, *[0] * 24)
        for pos, points in ((1, 25), (2, 18)))
    service.handle(packet(PacketId.SESSION, session, uid=11))
    service.handle(packet(PacketId.PARTICIPANTS, people, uid=11))
    service.handle(packet(PacketId.FINAL_CLASSIFICATION, final, uid=11))
    service.flush()

    def points():
        return [r["points"] for r in repo.season_data(season)["rounds"][0]["sessions"][0]["results"]]

    assert points() == [25, 18]
    repo.set_setting(f"points:{season}", "f1-2009")
    assert points() == [10, 8]
    assert repo.list_seasons()[0]["pointsSystem"] == "f1-2009"
    repo.set_setting(f"points:{season}", "game")
    assert points() == [25, 18]

    assert points_for("f1-2009", "Carrera", 9, True, 2) == 0        # en 2009 puntúan ocho
    assert points_for("f1-2009", "Carrera", 3, False, 0) == 0       # abandono
    assert points_for("f1-2009", "Sprint", 1, True, 8) == 8         # el sprint no se toca


def test_turquia_y_la_segunda_numeracion_de_equipos_del_mod_2009():
    from app.names import TEAMS_MOD_2009, track_for
    assert track_for(-1, 5295) == ("GP de Turquía", "Istanbul Park")
    assert TEAMS_MOD_2009[244] == "Ferrari" and TEAMS_MOD_2009[253] == "Williams"
    assert all(TEAMS_MOD_2009[i] == TEAMS_MOD_2009[i + 234] for i in range(10, 20))


def test_un_mod_que_repite_el_identificador_no_pierde_la_siguiente_carrera():
    repo = Repo(":memory:")
    season = repo.create_season("2009")
    service = TelemetryService(TelemetryStore(repo), save_delay=999)

    def race(track_length, best_base, clock):
        def send(packet_id, body):
            data = bytearray(packet(packet_id, body, uid=21))
            data[15:19] = struct.pack("<f", clock)
            service.handle(bytes(data))
        session = struct.pack("<BbbBHBb", 0, 30, 22, 30, track_length, 15, -1)
        people = bytes([2]) + b"".join(
            struct.pack("<7B32s2BHBB12B", 1, driver, 0, team, 0, number, 1, name, 1, 0, 0, 1, 0, *[0] * 12)
            for driver, team, number, name in ((239, 249, 1, b"BUTTON"), (249, 250, 2, b"VETTEL")))
        final = bytes([2]) + b"".join(
            struct.pack("<7BIdBBB24B", pos, 30, pos, 0, 0, 3, 2, best_base + pos, 400.0 + pos, 0, 0, 0, *[0] * 24)
            for pos in (1, 2))
        send(PacketId.SESSION, session)
        send(PacketId.PARTICIPANTS, people)
        if late:        # los resultados llegan después, con una hora muy anterior a la de la bandera
            clock = 1900.0
        send(PacketId.FINAL_CLASSIFICATION, final)
        service.flush()

    late = True
    race(5295, 80000, 2600.0)
    late = False
    race(5053, 70000, 1.0)      # mismo identificador, el reloj empieza de nuevo
    race(5053, 70000, 2.0)      # pantalla de resultados repetida: no se duplica

    rounds = repo.season_data(season)["rounds"]
    assert [r["name"] for r in rounds] == ["GP de Turquía", "GP de Gran Bretaña"]
    assert [len(r["sessions"]) for r in rounds] == [1, 1]
