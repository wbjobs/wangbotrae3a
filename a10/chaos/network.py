from docker.models.containers import Container
from typing import Optional
import re
from .docker_client import DockerClient
from .logger import print_success, print_error, print_info, print_step, print_warning
from .state import ChaosState


class NetworkChaos:
    def __init__(self, docker_client: DockerClient, state: ChaosState):
        self.docker = docker_client
        self.state = state

    @staticmethod
    def _validate_time(value: str, param_name: str):
        if not re.match(r"^\d+(ms|us|s)$", value):
            raise ValueError(
                f"{param_name} 格式无效: '{value}'，需要如 100ms, 500us, 2s"
            )

    @staticmethod
    def _validate_percent(value: int, param_name: str):
        if not 0 <= value <= 100:
            raise ValueError(f"{param_name} 必须在 0-100 之间，当前: {value}")

    def _check_tc_available(self, container: Container) -> bool:
        return self.docker.check_command_exists(container, "tc")

    def _get_interface(self, container: Container) -> str:
        exit_code, stdout, _ = self.docker.exec_command(
            container, "ip route | grep default | awk '{print $5}'"
        )
        if exit_code == 0 and stdout.strip():
            return stdout.strip()
        return "eth0"

    def _build_delay_cmd(
        self,
        interface: str,
        delay: str,
        jitter: Optional[str] = None,
        correlation: Optional[int] = None,
    ) -> str:
        parts = [f"tc qdisc add dev {interface} root netem delay {delay}"]
        if jitter:
            self._validate_time(jitter, "jitter")
            parts[0] += f" {jitter}"
            if correlation is not None:
                self._validate_percent(correlation, "correlation")
                parts[0] += f" {correlation}%"
        elif correlation is not None:
            self._validate_percent(correlation, "correlation")
            parts[0] += f" 0ms {correlation}%"
        return " ".join(parts)

    def _clean_existing_rules(
        self, container: Container, interface: str, experiment_type: str
    ):
        print_info("清理旧的 tc 规则...")
        self.clean_network(container, interface)
        
        old_exps = self.state.get_experiments(container.id)
        network_types = {"network_delay", "network_loss"}
        for exp in old_exps:
            if exp["type"] in network_types:
                self.state.remove_experiment(exp["id"])
                print_info(f"已移除旧实验: {exp['id']} ({exp['type']})")

    def inject_delay(
        self,
        container_name: str,
        delay: str,
        jitter: Optional[str] = None,
        correlation: Optional[int] = None,
        interface: Optional[str] = None,
    ) -> bool:
        self._validate_time(delay, "delay")

        print_step(1, 5, f"查找容器: {container_name}")
        container = self.docker.get_container(container_name)
        if not container:
            print_error(f"容器 {container_name} 不存在")
            return False
        print_success(f"找到容器: {container.name} (ID: {container.id[:12]})")

        print_step(2, 5, "检查 tc 命令可用性")
        if not self._check_tc_available(container):
            print_error("容器内缺少 tc 命令，请使用包含 iproute2 的镜像")
            return False
        print_success("tc 命令可用")

        if not interface:
            interface = self._get_interface(container)
        print_info(f"使用网络接口: {interface}")

        print_step(3, 5, "清理已有规则")
        self._clean_existing_rules(container, interface, "network_delay")

        print_step(4, 5, "注入网络延迟")
        netem_cmd = self._build_delay_cmd(interface, delay, jitter, correlation)

        exit_code, stdout, stderr = self.docker.exec_command(
            container, netem_cmd, privileged=True
        )
        if exit_code != 0:
            print_error(f"注入失败: {stderr or stdout}")
            return False

        print_success(f"成功注入网络延迟: {delay}")
        if jitter:
            print_info(f"抖动范围: +/-{jitter} (正态分布)")
        if correlation is not None:
            print_info(f"相关性: {correlation}% (延迟值与前一个包的相关程度)")

        print_step(5, 5, "保存实验状态")
        exp_id = self.state.add_experiment(
            container.id,
            container.name,
            "network_delay",
            {
                "interface": interface,
                "delay": delay,
                "jitter": jitter,
                "correlation": correlation,
                "command": netem_cmd,
            },
        )
        print_success(f"实验已保存 (ID: {exp_id})")
        return True

    def inject_loss(
        self,
        container_name: str,
        loss_percent: float,
        interface: Optional[str] = None,
    ) -> bool:
        print_step(1, 5, f"查找容器: {container_name}")
        container = self.docker.get_container(container_name)
        if not container:
            print_error(f"容器 {container_name} 不存在")
            return False
        print_success(f"找到容器: {container.name} (ID: {container.id[:12]})")

        print_step(2, 5, "检查 tc 命令可用性")
        if not self._check_tc_available(container):
            print_error("容器内缺少 tc 命令，请使用包含 iproute2 的镜像")
            return False
        print_success("tc 命令可用")

        if not interface:
            interface = self._get_interface(container)
        print_info(f"使用网络接口: {interface}")

        print_step(3, 5, "清理已有规则")
        self._clean_existing_rules(container, interface, "network_loss")

        print_step(4, 5, f"注入网络丢包: {loss_percent}%")
        netem_cmd = f"tc qdisc add dev {interface} root netem loss {loss_percent}%"

        exit_code, stdout, stderr = self.docker.exec_command(
            container, netem_cmd, privileged=True
        )
        if exit_code != 0:
            print_error(f"注入失败: {stderr or stdout}")
            return False

        print_success(f"成功注入网络丢包: {loss_percent}%")

        print_step(5, 5, "保存实验状态")
        exp_id = self.state.add_experiment(
            container.id,
            container.name,
            "network_loss",
            {"interface": interface, "loss_percent": loss_percent, "command": netem_cmd},
        )
        print_success(f"实验已保存 (ID: {exp_id})")
        return True

    def clean_network(self, container: Container, interface: Optional[str] = None) -> bool:
        if not interface:
            interface = self._get_interface(container)

        print_info(f"清除接口 {interface} 的网络规则")
        exit_code, stdout, stderr = self.docker.exec_command(
            container, f"tc qdisc del dev {interface} root", privileged=True
        )
        if exit_code != 0:
            if "No such file or directory" in stdout or "No such file or directory" in stderr:
                print_info("没有需要清除的网络规则")
                return True
            print_warning(f"清除规则时出现警告: {stderr or stdout}")
        return True
