# F1 Metrics

App local para llevar tus campeonatos de F1 25: captura la telemetría UDP del juego (o importa sus CSV) y muestra clasificaciones, sesiones, vueltas y análisis.

## Puesta en marcha

Requiere Python 3.12+, Node 22+ (interfaz) y Rust (companion).

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m pip install -r requirements.txt
cd web\my-app; npm ci; npm run build; cd ..\..
cargo build --release --manifest-path companion\Cargo.toml
copy companion\target\release\F1Metrics.exe .
```

Abre **F1Metrics.exe**: arranca el servidor, indica si llegan paquetes del juego y tiene un botón para abrir <http://localhost:3000>. Al cerrarlo, se detiene todo. Sin el companion: `.venv\Scripts\python main.py`.

En F1 25, **Ajustes → Configuración de telemetría**: UDP activada, **formato 2025**, IP `127.0.0.1` (o la de este PC si juegas en otro equipo), puerto `20777`.

## Estructura

| Ruta | Contenido |
|---|---|
| `receiver.py`, `parser_handler.py`, `constants.py`, `parsers/` | Recepción UDP y decodificación de los 16 paquetes |
| `app/` | Acumulador de sesiones, SQLite, clasificación y API (FastAPI) |
| `web/my-app/` | Interfaz en React + TypeScript, con gráficos Recharts |
| `web/legacy/` | Interfaz anterior en JavaScript (solo si no se ha compilado React) |
| `companion/` | App de escritorio en Rust (Win32) |
| `tests/` | `pytest` |

## Datos y privacidad

La base de datos y las grabaciones quedan en `data/`, excluida de git. No subas CSV reales: llevan apodos de otros jugadores.

La web solo escucha en `127.0.0.1`. El puerto UDP escucha en la red local para recibir desde una consola.
