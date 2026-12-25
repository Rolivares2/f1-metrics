"""Hilo que recibe UDP, acumula por sesión, graba los paquetes y guarda al terminar."""
import gzip
import logging
import struct
import threading
import time
from datetime import datetime
from pathlib import Path

from constants import PacketId
from parser_handler import decode, PACKET_FORMAT
from parsers.header import parse_header
from receiver import UDPReceiver
from app.accumulator import SessionAccumulator

log = logging.getLogger("f1metrics")
SAVE_DELAY_S = 3      # tras la clasificación final llega el historial de cada coche
IDLE_CLOSE_S = 20
KEEP_CAPTURES = 3


class TelemetryService:
    def __init__(self, store, capture_dir=None, save_delay=SAVE_DELAY_S):
        self.store = store
        self.capture_dir = Path(capture_dir) if capture_dir else None
        self.save_delay = save_delay
        self.acc = None
        self.saved_uids = set()
        self.saved_events = []  # para avisar a la interfaz
        self.capture = None
        self._timer = None
        self.lock = threading.RLock()
        self.stats = {"listening": False, "port": None, "packets": 0, "ignored": 0, "lastPacketAt": None,
                      "warning": None, "lastSaved": None}

    def listen(self, host, port):
        try:
            receiver = UDPReceiver(ip=host, port=port)
        except OSError as error:
            self.stats["warning"] = f"No se puede escuchar el puerto UDP {port}: ¿hay otra app de telemetría abierta?"
            log.error("%s (%s)", self.stats["warning"], error)
            return
        self.stats.update(listening=True, port=port)

        def receive():
            for data in receiver.packets():
                try:
                    self.handle(data)
                except Exception:
                    log.exception("Paquete no procesado")

        def tick():
            while True:
                time.sleep(1)
                self.tick()

        threading.Thread(target=receive, daemon=True).start()
        threading.Thread(target=tick, daemon=True).start()
        log.info("Telemetría UDP escuchando en %s:%s", host, port)

    def handle(self, data):
        decoded = decode(data)
        with self.lock:
            if decoded is None:
                self.stats["ignored"] += 1
                self._check_format(data)
                return
            header, packet_id, payload = decoded
            if header.session_uid == 0:  # menús
                return
            self.stats["packets"] += 1
            self.stats["lastPacketAt"] = int(time.time() * 1000)
            self.stats["warning"] = None

            if not self.acc or self.acc.uid != str(header.session_uid) or self._restarted(header, packet_id):
                self.flush()
                self.saved_uids.discard(str(header.session_uid))
                self.acc = SessionAccumulator(header)
                self._open_capture(self.acc.uid)
            if self.capture:
                self.capture.write(struct.pack("<H", len(data)) + data)
            self.acc.add(header, packet_id, payload)

            # la contrarreloj no tiene resultados: se guarda al terminar la sesión
            if packet_id == PacketId.EVENT and payload.code == "SEND" and self.acc.is_time_trial:
                self.flush()
            if packet_id == PacketId.FINAL_CLASSIFICATION and self.acc.uid not in self.saved_uids and not self._timer:
                self._timer = threading.Timer(self.save_delay, self.flush)
                self._timer.daemon = True
                self._timer.start()

    def _restarted(self, header, packet_id):
        """Otra sesión con el mismo identificador: el reloj vuelve mucho más atrás que un flashback.

        Solo lo decide el paquete de sesión: tras la carrera llegan resultados e historiales con la
        hora antigua, y tomarlos como una sesión nueva descartaría la que se acaba de correr.
        """
        if packet_id != PacketId.SESSION:
            return False
        margin = 60 if self.acc.uid in self.saved_uids else 600
        return header.session_time + margin < self.acc.time

    def _check_format(self, data):
        try:
            header = parse_header(data)
        except struct.error:
            return
        if header.packet_format != PACKET_FORMAT:
            self.stats["warning"] = (f"El juego envía el formato {header.packet_format}. Cambia \"Formato UDP\" a "
                                     f"{PACKET_FORMAT} en los ajustes de telemetría.")
            self.stats["lastPacketAt"] = int(time.time() * 1000)

    def flush(self):
        """Guarda la sesión en curso si está completa y aún no se había guardado."""
        with self.lock:
            if self._timer:
                self._timer.cancel()
                self._timer = None
            acc = self.acc
            if not acc or acc.uid in self.saved_uids or not acc.is_complete:
                return
            try:
                saved = self.store.save(acc.finalize())
                self.saved_uids.add(acc.uid)
                if saved:
                    self.stats["lastSaved"] = {**saved, "at": int(time.time() * 1000)}
                    self.saved_events.append(saved)
                    log.info("Sesión guardada: %s (%s)", saved["gp"], saved["type"])
            except Exception as error:
                self.stats["warning"] = f"No se pudo guardar la sesión: {error}"
                log.exception("Error al guardar")

    def tick(self):
        with self.lock:
            last = self.stats["lastPacketAt"]
            idle = IDLE_CLOSE_S * (15 if self.acc and self.acc.is_time_trial else 1)
            if self.capture:
                self.capture.flush()  # Z_SYNC_FLUSH: lo escrito sobrevive aunque el proceso muera
            if last and self.capture and time.time() - last / 1000 > idle:
                self.flush()
                self._close_capture()

    def _open_capture(self, uid):
        self._close_capture()
        if not self.capture_dir or not self.store.capture_enabled():
            return
        self.capture_dir.mkdir(parents=True, exist_ok=True)
        old = sorted(self.capture_dir.glob("*.f1cap.gz"))
        for path in old[: max(0, len(old) - (KEEP_CAPTURES - 1))]:
            path.unlink(missing_ok=True)
        stamp = datetime.now().strftime("%Y%m%d%H%M%S")
        self.capture = gzip.open(self.capture_dir / f"{stamp}_{uid}.f1cap.gz", "wb", compresslevel=1)

    def _close_capture(self):
        if self.capture:
            self.capture.close()
            self.capture = None

    def snapshot(self):
        with self.lock:
            last = self.stats["lastPacketAt"]
            live = {**self.acc.live_view(), "saved": self.acc.uid in self.saved_uids} if self.acc else None
            return {**self.stats, "receiving": bool(last) and time.time() - last / 1000 < 5, "live": live}
