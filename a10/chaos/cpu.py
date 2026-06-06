from docker.models.containers import Container
from typing import Optional
from .docker_client import DockerClient
from .logger import print_success, print_error, print_info, print_step, print_warning
from .state import ChaosState


class CPUChaos:
    def __init__(self, docker_client: DockerClient, state: ChaosState):
        self.docker = docker_client
        self.state = state

    def _check_stress_available(self, container: Container) -> bool:
        exit_code, _, _ = self.docker.exec_command(container, "which stress-ng || which stress")
        return exit_code == 0

    def inject_load(
        self,
        container_name: str,
        workers: int = 1,
        duration: Optional[str] = None,
    ) -> bool:
        print_step(1, 4, f"查找容器: {container_name}")
        container = self.docker.get_container(container_name)
        if not container:
            print_error(f"容器 {container_name} 不存在")
            return False
        print_success(f"找到容器: {container.name} (ID: {container.id[:12]})")

        print_step(2, 4, "检查 stress 工具可用性")
        has_stress = self._check_stress_available(container)
        if not has_stress:
            print_warning("容器内未找到 stress-ng 或 stress，将使用 Python 脚本")
            use_python = True
        else:
            print_success("stress 工具可用")
            use_python = False

        print_step(3, 4, f"启动 CPU 满载 ({workers} 个工作进程)")
        if use_python:
            stress_cmd = self._get_python_stress_script(workers)
            cmd = f"python3 -c \"{stress_cmd}\" || python -c \"{stress_cmd}\""
        else:
            if duration:
                cmd = f"stress-ng --cpu {workers} --timeout {duration} > /dev/null 2>&1 &"
            else:
                cmd = f"stress-ng --cpu {workers} > /dev/null 2>&1 &"

        exit_code, stdout, stderr = self.docker.exec_command(
            container, cmd, privileged=True
        )
        if exit_code != 0:
            print_error(f"启动 CPU 负载失败: {stderr or stdout}")
            return False

        print_success(f"成功启动 CPU 满载，使用 {workers} 个核心")
        if duration:
            print_info(f"持续时间: {duration}")

        print_step(4, 4, "保存实验状态")
        exp_id = self.state.add_experiment(
            container.id,
            container.name,
            "cpu_load",
            {
                "workers": workers,
                "duration": duration,
                "use_python": use_python,
            },
        )
        print_success(f"实验已保存 (ID: {exp_id})")
        return True

    def _get_python_stress_script(self, workers: int) -> str:
        script = f"""
import multiprocessing
import time
import sys

def stress():
    while True:
        pass

if __name__ == '__main__':
    processes = []
    for _ in range({workers}):
        p = multiprocessing.Process(target=stress)
        p.daemon = True
        p.start()
        processes.append(p)
    while True:
        time.sleep(3600)
"""
        return script.replace("\n", "\\n").replace('"', '\\"')

    def clean_cpu(self, container: Container) -> bool:
        print_info("终止容器内的 stress 进程")
        
        cmds = [
            "pkill -f stress-ng || true",
            "pkill -f stress || true",
            "pkill -f 'python.*stress' || true",
        ]
        
        for cmd in cmds:
            self.docker.exec_command(container, cmd, privileged=True)
        
        print_info("已发送终止信号")
        return True
