"""Tablas de los apéndices, con los nombres en el mismo formato que el CSV del juego."""

TEAMS = {
    0: "Mercedes-AMG Petronas", 1: "Scuderia Ferrari HP", 2: "Red Bull", 3: "Williams", 4: "Aston Martin",
    5: "Alpine", 6: "Visa Cash App Racing Bulls", 7: "Haas", 8: "McLaren", 9: "KICK Sauber",
    41: "F1 Generic", 104: "Equipo propio", 129: "Konnersport", 154: "APXGP",
}

# Mod de temporadas antiguas (Swofty): ids de equipo nuevos, deducidos de los pilotos de cada uno.
TEAMS_MOD_2009 = {
    10: "Ferrari", 11: "Force India", 12: "Toyota", 13: "Renault", 14: "McLaren",
    15: "Brawn GP", 16: "Red Bull", 17: "BMW Sauber", 18: "Toro Rosso", 19: "Williams",
}
# Otra versión del mod numera los mismos equipos, en el mismo orden, a partir del 244.
TEAMS_MOD_2009.update({team + 234: name for team, name in list(TEAMS_MOD_2009.items())})

_DRIVERS = (
    "0:Carlos Sainz|2:Daniel Ricciardo|3:Fernando Alonso|4:Felipe Massa|7:Lewis Hamilton|9:Max Verstappen|"
    "10:Nico Hülkenberg|11:Kevin Magnussen|14:Sergio Pérez|15:Valtteri Bottas|17:Esteban Ocon|19:Lance Stroll|"
    "20:Arron Barnes|21:Martin Giles|22:Alex Murray|23:Lucas Roth|24:Igor Correia|25:Sophie Levasseur|"
    "26:Jonas Schiffer|27:Alain Forest|28:Jay Letourneau|29:Esto Saari|30:Yasar Atiyeh|31:Callisto Calabresi|"
    "32:Naota Izumi|33:Howard Clarke|34:Lars Kaufmann|35:Marie Laursen|36:Flavio Nieves|38:Klimek Michalski|"
    "39:Santiago Moreno|40:Benjamin Coppens|41:Noah Visser|50:George Russell|54:Lando Norris|58:Charles Leclerc|"
    "59:Pierre Gasly|62:Alexander Albon|70:Rashid Nair|71:Jack Tremblay|77:Ayrton Senna|80:Guanyu Zhou|"
    "83:Juan Manuel Correa|90:Michael Schumacher|94:Yuki Tsunoda|102:Aidan Jackson|109:Jenson Button|"
    "110:David Coulthard|112:Oscar Piastri|113:Liam Lawson|116:Richard Verschoor|123:Enzo Fittipaldi|"
    "125:Mark Webber|126:Jacques Villeneuve|127:Callie Mayer|132:Logan Sargeant|136:Jack Doohan|"
    "137:Amaury Cordeel|138:Dennis Hauger|145:Zane Maloney|146:Victor Martins|147:Oliver Bearman|148:Jak Crawford|"
    "149:Isack Hadjar|152:Roman Stanek|153:Kush Maini|156:Brendon Leigh|157:David Tonizza|158:Jarno Opmeer|"
    "159:Lucas Blakeley|160:Paul Aron|161:Gabriel Bortoleto|162:Franco Colapinto|163:Taylor Barnard|"
    "164:Joshua Dürksen|165:Andrea-Kimi Antonelli|166:Ritomo Miyata|167:Rafael Villagómez|168:Zak O’Sullivan|"
    "169:Pepe Marti|170:Sonny Hayes|171:Joshua Pearce|172:Callum Voisin|173:Matias Zagazeta|174:Nikola Tsolov|"
    "175:Tim Tramnitz|185:Luca Cortez"
)


def _driver(entry):
    code, full = entry.split(":")
    first, last = full.rsplit(" ", 1)
    return int(code), f"{first} {last.upper()}"


DRIVERS = dict(map(_driver, _DRIVERS.split("|")))

TRACKS = {
    0: ("GP de Australia", "Melbourne"), 2: ("GP de China", "Shanghái"), 3: ("GP de Baréin", "Sakhir"),
    4: ("GP de España", "Barcelona"), 5: ("GP de Mónaco", "Montecarlo"), 6: ("GP de Canadá", "Montreal"),
    7: ("GP de Gran Bretaña", "Silverstone"), 9: ("GP de Hungría", "Budapest"), 10: ("GP de Bélgica", "Spa-Francorchamps"),
    11: ("GP de Italia", "Monza"), 12: ("GP de Singapur", "Marina Bay"), 13: ("GP de Japón", "Suzuka"),
    14: ("GP de Abu Dabi", "Yas Marina"), 15: ("GP de Estados Unidos", "Austin"), 16: ("GP de São Paulo", "Interlagos"),
    17: ("GP de Austria", "Spielberg"), 19: ("GP de Ciudad de México", "Ciudad de México"), 20: ("GP de Azerbaiyán", "Bakú"),
    26: ("GP de los Países Bajos", "Zandvoort"), 27: ("GP de Emilia-Romaña", "Imola"), 29: ("GP de Arabia Saudí", "Yeda"),
    30: ("GP de Miami", "Miami"), 31: ("GP de Las Vegas", "Las Vegas"), 32: ("GP de Catar", "Lusail"),
    39: ("GP de Gran Bretaña (inverso)", "Silverstone"), 40: ("GP de Austria (inverso)", "Spielberg"),
    41: ("GP de los Países Bajos (inverso)", "Zandvoort"),
}

# Los mods (p. ej. Swofty) envían trackId = -1; la longitud de la pista permite reconocer las conocidas.
TRACKS_BY_LENGTH = {5551: ("GP de Malasia", "Sepang"), 5295: ("GP de Turquía", "Istanbul Park"),
                    5053: ("GP de Gran Bretaña", "Silverstone"), 5074: ("GP de Alemania", "Nürburgring")}


def track_for(track_id, length):
    if track_id in TRACKS:
        return TRACKS[track_id]
    return TRACKS_BY_LENGTH.get(length, (f"Circuito {track_id}" if track_id >= 0 else "Circuito desconocido", ""))


PENALTIES = [
    "Drive through", "Stop & Go", "Sanción en parrilla", "Recordatorio", "Penalización de tiempo", "Aviso",
    "Descalificación", "Fuera de la vuelta de formación", "Aparcado demasiado tiempo", "Normativa de neumáticos",
    "Vuelta invalidada", "Esta vuelta y la siguiente invalidadas", "Vuelta invalidada",
    "Esta vuelta y la siguiente invalidadas", "Esta vuelta y la anterior invalidadas",
    "Esta vuelta y la anterior invalidadas", "Retirado", "Bandera negra",
]

INFRINGEMENTS = [
    "Bloqueo por conducir lento", "Bloqueo en sentido contrario", "Marcha atrás en la salida", "Colisión grave",
    "Colisión leve", "No devolver posición tras colisión", "No devolver posiciones tras colisión",
    "Ganar tiempo recortando curva", "Adelantar recortando curva", "Adelantar a varios recortando curva",
    "Cruzar la salida de boxes", "Ignorar bandera azul", "Ignorar bandera amarilla", "Ignorar drive through",
    "Demasiados drive through", "Cumplir drive through en n vueltas", "Cumplir drive through esta vuelta",
    "Exceso de velocidad en boxes", "Aparcado demasiado tiempo", "Ignorar normativa de neumáticos",
    "Demasiadas sanciones", "Varios avisos", "Cerca de la descalificación", "Normativa de neumáticos",
    "Normativa de neumáticos", "Recorte de curva", "Salirse de pista", "Recorte de curva (ganancia menor)",
    "Recorte de curva (ganancia notable)", "Recorte de curva (ganancia extrema)", "Apoyarse en el muro",
    "Flashback usado", "Reinicio en pista", "Bloquear el pit lane", "Salida anticipada", "Choque con coche de seguridad",
    "Adelantar al coche de seguridad", "Exceso de ritmo con coche de seguridad", "Exceso de ritmo con safety virtual",
    "Ir demasiado lento en la formación", "Aparcar en la formación", "Avería mecánica", "Daños terminales",
    "Quedarse atrás del coche de seguridad", "Bandera negra", "Stop & Go sin cumplir", "Drive through sin cumplir",
    "Cambio de motor", "Cambio de caja", "Cambio en parque cerrado", "Sanción de liga", "Sanción repetida",
    "Ganancia ilegal de tiempo", "Parada obligatoria", "Atributo asignado",
]

RESULT_REASONS = ["", "Retirado", "Finalizado", "Daños terminales", "Inactivo", "Vueltas insuficientes",
                  "Bandera negra", "Bandera roja", "Fallo mecánico", "Sesión omitida", "Sesión simulada"]


def lookup(table, index, default):
    return table[index] if 0 <= index < len(table) else default


_ALIASES = {
    "ers_assist": "ERSAssist", "affects_licence_level_mp": "affectsLicenceLevelMP", "drs_assist": "DRSAssist", "rl_tyre_pressure": "rearLeftTyrePressure",
    "rr_tyre_pressure": "rearRightTyrePressure", "fl_tyre_pressure": "frontLeftTyrePressure",
    "fr_tyre_pressure": "frontRightTyrePressure", "front_anti_roll": "frontAntiRollBar",
    "rear_anti_roll": "rearAntiRollBar", "engine_mguh_wear": "engineMGUHWear", "engine_es_wear": "engineESWear",
    "engine_ce_wear": "engineCEWear", "engine_ice_wear": "engineICEWear", "engine_mguk_wear": "engineMGUKWear",
    "engine_tc_wear": "engineTCWear", "abs": "antiLockBrakes",
}


def camel(value):
    """Claves en camelCase, que es lo que consume la interfaz."""
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if key not in _ALIASES:
                head, *rest = key.split("_")
                out[head + "".join(w.capitalize() for w in rest)] = camel(item)
            else:
                out[_ALIASES[key]] = camel(item)
        return out
    if isinstance(value, (list, tuple)):
        return [camel(v) for v in value]
    return value
