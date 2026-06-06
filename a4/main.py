import asyncio
import json
import threading
import time
from pathlib import Path
from queue import Queue, Empty
from typing import Dict, Set

import numpy as np
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

from n_body import NBodySimulator


class SimulationEngine:
    def __init__(self, num_bodies: int = 50, target_fps: int = 60):
        self.simulator = NBodySimulator(
            num_bodies=num_bodies,
            softening=0.3,
            dt=0.005,
            g=1.0,
            bounds=10.0,
            use_bounds=False,
            use_optimization=True,
            theta=0.5,
            speed=1.0,
            direct_threshold=200,
        )
        self.target_fps = target_fps
        self.frame_interval = 1.0 / target_fps
        self._latest_coords: np.ndarray = np.array([])
        self._latest_masses: np.ndarray = np.array([])
        self._latest_energy: float = 0.0
        self._latest_stats: Dict = {}
        self._lock = threading.Lock()
        self._running = False
        self._thread: threading.Thread = None
        self._command_queue: Queue = Queue()
        self._client_count = 0

    def start(self):
        if self._running:
            return
        self._running = True
        self._thread = threading.Thread(target=self._run_loop, daemon=True)
        self._thread.start()

    def stop(self):
        self._running = False
        if self._thread:
            self._thread.join()

    def _run_loop(self):
        while self._running:
            start_time = time.perf_counter()

            while True:
                try:
                    cmd = self._command_queue.get_nowait()
                    self._handle_command(cmd)
                except Empty:
                    break

            if self._client_count > 0:
                self.simulator.step()

            with self._lock:
                self._latest_coords = self.simulator.get_coordinates()
                self._latest_masses = self.simulator.get_masses()
                self._latest_energy = self.simulator.compute_energy()
                self._latest_stats = self.simulator.get_stats()

            elapsed = time.perf_counter() - start_time
            sleep_time = self.frame_interval - elapsed
            if sleep_time > 0:
                time.sleep(sleep_time)

    def _handle_command(self, cmd: Dict):
        action = cmd.get("action")
        if action == "set_num_bodies":
            count = cmd.get("count", 50)
            self.simulator.update_body_count(max(1, min(2000, int(count))))
        elif action == "reset":
            self.simulator.reset()
        elif action == "set_speed":
            speed = cmd.get("speed", 1.0)
            self.simulator.set_speed(speed)
        elif action == "set_optimization":
            enabled = cmd.get("enabled", True)
            theta = cmd.get("theta", 0.5)
            self.simulator.set_optimization(enabled, theta)

    def send_command(self, cmd: Dict):
        self._command_queue.put(cmd)

    def get_latest_frame(self) -> Dict:
        with self._lock:
            coords = self._latest_coords.tolist() if self._latest_coords.size else []
            masses = self._latest_masses.tolist() if self._latest_masses.size else []
            energy = self._latest_energy
            stats = self._latest_stats.copy()
        return {
            "type": "frame",
            "coordinates": coords,
            "masses": masses,
            "count": len(coords),
            "bounds": self.simulator.bounds,
            "energy": energy,
            "stats": stats,
        }

    def increment_client(self):
        self._client_count += 1

    def decrement_client(self):
        self._client_count = max(0, self._client_count - 1)


app = FastAPI(title="N-Body Simulator")

static_dir = Path(__file__).parent / "static"
static_dir.mkdir(exist_ok=True)
app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

engine = SimulationEngine(num_bodies=50, target_fps=60)
engine.start()

active_connections: Set[WebSocket] = set()


@app.get("/")
async def root():
    return FileResponse(static_dir / "index.html")


@app.websocket("/ws/simulate")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    active_connections.add(websocket)
    engine.increment_client()

    try:
        send_task = asyncio.create_task(_send_frames(websocket))
        recv_task = asyncio.create_task(_receive_commands(websocket))
        await asyncio.gather(send_task, recv_task)
    except WebSocketDisconnect:
        pass
    finally:
        active_connections.discard(websocket)
        engine.decrement_client()


async def _send_frames(websocket: WebSocket):
    target_interval = 1.0 / 60.0
    while True:
        start = asyncio.get_event_loop().time()
        frame_data = engine.get_latest_frame()
        try:
            await websocket.send_text(json.dumps(frame_data))
        except Exception:
            break
        elapsed = asyncio.get_event_loop().time() - start
        sleep_time = target_interval - elapsed
        if sleep_time > 0:
            await asyncio.sleep(sleep_time)


async def _receive_commands(websocket: WebSocket):
    while True:
        try:
            data = await websocket.receive_text()
            try:
                cmd = json.loads(data)
                engine.send_command(cmd)
            except json.JSONDecodeError:
                pass
        except Exception:
            break
