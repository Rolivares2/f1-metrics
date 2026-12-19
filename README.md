# F1 Metrics

App local para llevar tus campeonatos de F1 25: captura la telemetría UDP del juego (o importa sus CSV) y muestra clasificaciones, sesiones, vueltas y análisis.

## Puesta en marcha

Requiere Python 3.12 o superior.

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python main.py
```

Abre <http://localhost:3000>. En Windows también puedes usar `iniciar.bat`.

En F1 25, **Ajustes → Configuración de telemetría**: UDP activada, **formato 2025**, IP `127.0.0.1` (o la de este PC si juegas en otro equipo), puerto `20777`.

## Estructura

| Ruta | Contenido |
|---|---|
| `receiver.py`, `parser_handler.py`, `constants.py`, `parsers/` | Recepción UDP y decodificación de los 16 paquetes |
| `app/` | Acumulador de sesiones, SQLite, clasificación y API (FastAPI) |
| `web/my-app/` | Interfaz nueva en React + TypeScript (en construcción) |
| `web/legacy/` | Interfaz actual en JavaScript, que sirve la app mientras tanto |
| `tests/` | `pytest` |

## Datos y privacidad

La base de datos y las grabaciones quedan en `data/`, excluida de git. No subas CSV reales: llevan apodos de otros jugadores.

La web solo escucha en `127.0.0.1`. El puerto UDP escucha en la red local para recibir desde una consola.
