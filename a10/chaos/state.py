import json
import os
from pathlib import Path
from typing import Dict, List, Optional
from datetime import datetime

STATE_FILE = Path.home() / ".chaos_cli" / "state.json"


class ChaosState:
    def __init__(self):
        self.state_file = STATE_FILE
        self.state_file.parent.mkdir(parents=True, exist_ok=True)
        self._load_state()

    def _load_state(self):
        if self.state_file.exists():
            with open(self.state_file, "r") as f:
                self.state = json.load(f)
        else:
            self.state = {"experiments": []}

    def _save_state(self):
        with open(self.state_file, "w") as f:
            json.dump(self.state, f, indent=2)

    def add_experiment(
        self,
        container_id: str,
        container_name: str,
        experiment_type: str,
        details: Dict,
    ):
        experiment = {
            "id": f"exp-{datetime.now().strftime('%Y%m%d%H%M%S')}",
            "container_id": container_id,
            "container_name": container_name,
            "type": experiment_type,
            "details": details,
            "created_at": datetime.now().isoformat(),
        }
        self.state["experiments"].append(experiment)
        self._save_state()
        return experiment["id"]

    def get_experiments(self, container_id: Optional[str] = None) -> List[Dict]:
        if container_id:
            return [
                exp
                for exp in self.state["experiments"]
                if exp["container_id"] == container_id
            ]
        return self.state["experiments"]

    def remove_experiment(self, experiment_id: str):
        self.state["experiments"] = [
            exp for exp in self.state["experiments"] if exp["id"] != experiment_id
        ]
        self._save_state()

    def clear_all(self) -> List[Dict]:
        experiments = self.state["experiments"].copy()
        self.state["experiments"] = []
        self._save_state()
        return experiments
