"""Recupera una sesión de una grabación (data/captures/*.f1cap.gz) que se cortó antes de los resultados.

Uso:
    python tools/recover.py <grabacion> [--puntos 10,8,6,5,4,3,2,1] [--db data/f1.db] [--guardar]

Sin --guardar solo muestra la clasificación reconstruida. Con --guardar hace antes una copia de la
base de datos. Los puntos los pone quien ejecuta la herramienta: el juego no los envió.
"""
import argparse
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.db import Repo
from app.recover import apply_times, recover
from app.store import TelemetryStore


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("grabacion", type=Path)
    parser.add_argument("--puntos", default="10,8,6,5,4,3,2,1", help="reparto por posición (por defecto, el de 2009)")
    parser.add_argument("--db", type=Path, default=Path("data/f1.db"))
    parser.add_argument("--gp", help="nombre de la pista, si el juego no la identifica")
    parser.add_argument("--guardar", action="store_true")
    args = parser.parse_args()

    points = [int(p) for p in args.puntos.split(",")]
    acc = recover(args.grabacion, points)
    record = apply_times(acc.finalize(), acc)
    if args.gp:
        record["gp"] = args.gp

    print(f"{record['gp']} · {record['type']} · {record['session']['totalLaps']} vueltas")
    for r in record["results"]:
        print(f"  {r['pos']:2d} {r['driver']:<14} {r['team']:<12} salida {r['grid']:2d} {r['time']:>10}  {r['points']:2d} pts {r['status']}")
    if not args.guardar:
        print("\nSimulación: no se ha guardado nada. Añade --guardar para guardarla.")
        return

    backup = args.db.with_name(f"{args.db.stem}-copia-{datetime.now():%Y%m%d-%H%M%S}.db")
    with sqlite3.connect(args.db) as source, sqlite3.connect(backup) as target:
        source.backup(target)
    print(f"\nCopia de seguridad: {backup}")

    played_at = datetime.fromtimestamp(args.grabacion.stat().st_mtime).isoformat(timespec="seconds")
    saved = TelemetryStore(Repo(args.db)).save(record, played_at=played_at)
    print("Ya estaba guardada." if saved is None else f"Guardada en la carrera {saved['roundNumber']} de la temporada {saved['seasonId']}.")


if __name__ == "__main__":
    main()
