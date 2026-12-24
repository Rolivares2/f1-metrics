"""Sistema de puntos de cada temporada.

En la base se guardan los puntos que envía el juego (siempre los de la F1 actual, aunque se juegue
con un mod de otra época). Si la temporada usa otro reglamento, se sustituyen al leerlos, así que
el cambio se puede deshacer en cualquier momento sin perder nada.
"""

GAME = "game"
SYSTEMS = {
    GAME: None,
    "f1-2009": (10, 8, 6, 5, 4, 3, 2, 1),  # reglamento de 2003 a 2009
}


def points_for(system, session_type, pos, finished, game_points):
    """Puntos de un resultado. Solo cambian las carreras: clasificación y sprint quedan como estaban."""
    scale = SYSTEMS.get(system)
    if scale is None or session_type != "Carrera":
        return game_points
    if not finished and not game_points:  # abandono o descalificación que el juego dejó sin puntos
        return 0
    return scale[pos - 1] if 1 <= pos <= len(scale) else 0
