import asyncio
import json
import sys
import struct
import numpy as np
from barnes_hut import BarnesHutSim, compute_kinetic_energy_numba


class SimulationServer:
    def __init__(self, host="0.0.0.0", port=8765):
        self.host = host
        self.port = port
        self.sim = BarnesHutSim(n_particles=5000, G=1.0, softening=2.0, theta=0.5, dt=0.01)
        self.clients = set()
        self.running = True
        self.paused = False
        self.steps_per_frame = 2
        self.initial_total_energy = None
        self.last_pe = 0.0
        self.last_total_e = 0.0
        self.frame_counter = 0

    async def handle_client(self, websocket):
        self.clients.add(websocket)
        try:
            async for message in websocket:
                await self._handle_message(message, websocket)
        except Exception:
            pass
        finally:
            self.clients.discard(websocket)

    async def _handle_message(self, message, websocket):
        try:
            data = json.loads(message)
            msg_type = data.get("type")

            if msg_type == "set_G":
                self.sim.G = float(data["value"])
            elif msg_type == "set_particle_count":
                n = int(data["value"])
                if n != self.sim.n_particles:
                    self.sim.reset_particles(n)
                    self.initial_total_energy = None
                    self.last_pe = 0.0
                    self.last_total_e = 0.0
            elif msg_type == "set_theta":
                self.sim.theta = float(data["value"])
            elif msg_type == "set_dt":
                self.sim.dt = float(data["value"])
            elif msg_type == "set_steps_per_frame":
                self.steps_per_frame = max(1, int(data["value"]))
            elif msg_type == "pause":
                self.paused = True
            elif msg_type == "resume":
                self.paused = False
            elif msg_type == "reset":
                self.sim.reset_particles(self.sim.n_particles)
                self.initial_total_energy = None
                self.last_pe = 0.0
                self.last_total_e = 0.0
            elif msg_type == "get_config":
                config = {
                    "type": "config",
                    "G": self.sim.G,
                    "n_particles": self.sim.n_particles,
                    "theta": self.sim.theta,
                    "dt": self.sim.dt,
                    "steps_per_frame": self.steps_per_frame,
                }
                await websocket.send(json.dumps(config))
        except Exception as e:
            pass

    async def simulation_loop(self):
        while self.running:
            if not self.paused and self.clients:
                for _ in range(self.steps_per_frame):
                    self.sim.step()

                positions = self.sim.get_state()
                n = positions.shape[0]
                pos_bytes = positions.astype(np.float32).tobytes()

                self.frame_counter += 1
                ke = compute_kinetic_energy_numba(self.sim.velocities, self.sim.masses)
                if self.frame_counter % 5 == 0:
                    pe = self.sim.compute_potential_energy()
                    self.last_pe = pe
                    self.last_total_e = ke + pe
                    if self.initial_total_energy is None and n > 0:
                        self.initial_total_energy = self.last_total_e
                else:
                    pe = self.last_pe
                    total_e = self.last_total_e

                total_e = ke + pe

                collision_indices = self.sim.detect_collisions(threshold_multiplier=5.0, max_collisions=50)
                c_count = len(collision_indices)
                collision_bytes = collision_indices.astype(np.int32).tobytes()

                header_size = 4 + 4 + 4 + 4 + 4
                msg = bytearray(header_size + len(pos_bytes) + len(collision_bytes))
                offset = 0

                struct.pack_into('<I', msg, offset, n)
                offset += 4

                struct.pack_into('<f', msg, offset, np.float32(ke))
                offset += 4

                struct.pack_into('<f', msg, offset, np.float32(pe))
                offset += 4

                struct.pack_into('<f', msg, offset, np.float32(total_e))
                offset += 4

                struct.pack_into('<I', msg, offset, c_count)
                offset += 4

                msg[offset:offset + len(pos_bytes)] = pos_bytes
                offset += len(pos_bytes)

                if c_count > 0:
                    msg[offset:offset + len(collision_bytes)] = collision_bytes

                dead = set()
                for client in self.clients:
                    try:
                        await client.send(msg)
                    except Exception:
                        dead.add(client)
                self.clients -= dead

            await asyncio.sleep(0.016)

    async def start(self):
        import websockets
        async with websockets.serve(self.handle_client, self.host, self.port):
            await self.simulation_loop()


async def main():
    server = SimulationServer()
    await server.start()


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())
