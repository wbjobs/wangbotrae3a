import docker
from docker.models.containers import Container
from typing import Tuple, Optional
from .logger import print_info, print_error


class DockerClient:
    def __init__(self):
        try:
            self.client = docker.from_env()
            self.client.ping()
        except Exception as e:
            raise RuntimeError(f"无法连接到 Docker: {e}")

    def get_container(self, container_name_or_id: str) -> Optional[Container]:
        try:
            return self.client.containers.get(container_name_or_id)
        except docker.errors.NotFound:
            return None

    def exec_command(
        self, container: Container, command: str, privileged: bool = False
    ) -> Tuple[int, str, str]:
        print_info(f"执行命令: {command}")
        exec_result = container.exec_run(
            command,
            privileged=privileged,
            stdout=True,
            stderr=True,
        )
        exit_code = exec_result.exit_code
        stdout = exec_result.output.decode("utf-8", errors="replace")
        stderr = ""
        return exit_code, stdout, stderr

    def check_command_exists(self, container: Container, command: str) -> bool:
        exit_code, _, _ = self.exec_command(container, f"which {command}")
        return exit_code == 0

    def get_container_netns(self, container: Container) -> str:
        pid = container.attrs["State"]["Pid"]
        return f"/proc/{pid}/ns/net"
