"""Clasificación de pilotos y constructores ronda a ronda (solo carrera y sprint).

Desempate como en F1: más victorias, luego más segundos puestos, etc.
"""
from app.csv_import import SCORING_TYPES

MAX_POS = 30


def resolver(aliases):
    def resolve(name):
        seen = set()
        while name in aliases and name not in seen:
            seen.add(name)
            name = aliases[name]
        return name
    return resolve


def build_standings(rounds, aliases=None):
    rounds = [r for r in rounds if any(s["type"] in SCORING_TYPES for s in r["sessions"])]
    resolve = resolver(aliases or {})
    n = len(rounds)
    drivers, teams = {}, {}

    for i, rnd in enumerate(rounds):
        for session in rnd["sessions"]:
            if session["type"] not in SCORING_TYPES:
                continue
            for r in session["results"]:
                name = resolve(r["driver"])
                d = drivers.setdefault(name, {"name": name, "team": "", "human": False, "cells": [None] * n,
                                              "positions": [[] for _ in range(n)]})
                d["team"] = r["team"] or d["team"]
                d["human"] = d["human"] or bool(r["human"])
                cell = d["cells"][i] or {"points": 0, "parts": []}
                d["cells"][i] = cell
                cell["points"] += r["points"]
                cell["parts"].append({"type": session["type"], "pos": r["pos"], "grid": r["grid"],
                                      "status": r["status"], "points": r["points"]})
                if session["type"] == "Carrera" and r["status"] == "FIN":
                    d["positions"][i].append(r["pos"])
                if r["team"]:
                    teams.setdefault(r["team"], {"name": r["team"], "points": [0] * n})["points"][i] += r["points"]

    for d in drivers.values():
        d["pointsByRound"] = [c["points"] if c else 0 for c in d["cells"]]
        d["cum"], d["counts"] = [], []
        total, counts = 0, [0] * MAX_POS
        for i in range(n):
            total += d["pointsByRound"][i]
            for pos in d["positions"][i]:
                if 1 <= pos <= MAX_POS:
                    counts[pos - 1] += 1
            d["cum"].append(total)
            d["counts"].append(list(counts))
        d["total"] = total
        d["wins"] = counts[0]
        d["podiums"] = sum(counts[:3])
        d["rankAt"] = []
        del d["positions"]

    def key_at(i):
        return lambda d: (-d["cum"][i], [-c for c in d["counts"][i]], d["name"].lower())

    ordered = list(drivers.values())
    for i in range(n):
        for index, d in enumerate(sorted(ordered, key=key_at(i))):
            d["rankAt"].append(index + 1)
    ordered.sort(key=key_at(n - 1) if n else lambda d: d["name"].lower())
    for index, d in enumerate(ordered):
        d["rank"] = index + 1

    team_list = list(teams.values())
    for team in team_list:
        total = 0
        team["cum"] = [total := total + p for p in team["points"]]
        team["total"] = total
    team_list.sort(key=lambda t: (-t["total"], t["name"].lower()))
    for index, team in enumerate(team_list):
        team["rank"] = index + 1

    return {
        "rounds": [{"id": r["id"], "number": r["number"], "name": r["name"], "scoring": True} for r in rounds],
        "drivers": ordered,
        "teams": team_list,
    }
