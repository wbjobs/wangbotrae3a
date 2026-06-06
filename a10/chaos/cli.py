import typer
from typing import Optional
from rich.table import Table
from .logger import console, print_header, print_success, print_error, print_info
from .docker_client import DockerClient
from .state import ChaosState
from .network import NetworkChaos
from .cpu import CPUChaos

app = typer.Typer(
    name="chaos",
    help="轻量级 Chaos Engineering CLI 工具",
    add_completion=False,
)
network_app = typer.Typer(help="网络故障注入")
app.add_typer(network_app, name="network")
cpu_app = typer.Typer(help="CPU 故障注入")
app.add_typer(cpu_app, name="cpu")

docker_client = None
state = None
network_chaos = None
cpu_chaos = None


def init_services():
    global docker_client, state, network_chaos, cpu_chaos
    try:
        docker_client = DockerClient()
        state = ChaosState()
        network_chaos = NetworkChaos(docker_client, state)
        cpu_chaos = CPUChaos(docker_client, state)
        return True
    except Exception as e:
        print_error(str(e))
        return False


@app.callback(invoke_without_command=True)
def main(
    ctx: typer.Context,
    version: Optional[bool] = typer.Option(
        None, "--version", "-v", help="显示版本信息"
    ),
):
    if version:
        from . import __version__
        print(f"chaos-cli v{__version__}")
        raise typer.Exit()
    if ctx.invoked_subcommand is None:
        print_header("Chaos CLI - 轻量级混沌工程工具")
        print_info("使用 --help 查看可用命令")


@network_app.command("delay", help="注入网络延迟")
def network_delay(
    container: str = typer.Option(..., "--container", "-c", help="容器名称或 ID"),
    time: str = typer.Option("1000ms", "--time", "-t", help="基础延迟时间，如 100ms"),
    jitter: Optional[str] = typer.Option(
        None, "--jitter", "-j",
        help="抖动幅度，延迟在 [time-jitter, time+jitter] 间正态分布波动，如 50ms"
    ),
    correlation: Optional[int] = typer.Option(
        None, "--correlation",
        help="延迟相关性 (0-100)，控制相邻包延迟值的关联程度，值越大概率越连续"
    ),
    interface: Optional[str] = typer.Option(None, "--interface", "-i", help="网络接口"),
):
    print_header("网络延迟注入")
    if not init_services():
        raise typer.Exit(code=1)
    try:
        success = network_chaos.inject_delay(container, time, jitter, correlation, interface)
    except ValueError as e:
        print_error(str(e))
        raise typer.Exit(code=1)
    if not success:
        raise typer.Exit(code=1)


@network_app.command("loss", help="注入网络丢包")
def network_loss(
    container: str = typer.Option(..., "--container", "-c", help="容器名称或 ID"),
    percent: float = typer.Option(10.0, "--percent", "-p", help="丢包百分比"),
    interface: Optional[str] = typer.Option(None, "--interface", "-i", help="网络接口"),
):
    print_header(f"网络丢包注入")
    if not init_services():
        raise typer.Exit(code=1)
    success = network_chaos.inject_loss(container, percent, interface)
    if not success:
        raise typer.Exit(code=1)


@cpu_app.command("load", help="CPU 满载")
def cpu_load(
    container: str = typer.Option(..., "--container", "-c", help="容器名称或 ID"),
    workers: int = typer.Option(1, "--workers", "-w", help="工作进程数"),
    duration: Optional[str] = typer.Option(None, "--duration", "-d", help="持续时间"),
):
    print_header(f"CPU 满载注入")
    if not init_services():
        raise typer.Exit(code=1)
    success = cpu_chaos.inject_load(container, workers, duration)
    if not success:
        raise typer.Exit(code=1)


@app.command("stop", help="停止所有故障注入")
def stop_experiments(
    container: Optional[str] = typer.Option(
        None, "--container", "-c", help="指定容器，不指定则停止所有"
    ),
):
    print_header("停止故障注入")
    if not init_services():
        raise typer.Exit(code=1)

    if container:
        print_info(f"停止容器 {container} 的所有实验")
        container_obj = docker_client.get_container(container)
        if not container_obj:
            print_error(f"容器 {container} 不存在")
            raise typer.Exit(code=1)

        exps = state.get_experiments(container_obj.id)
        if not exps:
            print_info("该容器没有运行中的实验")
            return

        network_chaos.clean_network(container_obj)
        cpu_chaos.clean_cpu(container_obj)

        for exp in exps:
            state.remove_experiment(exp["id"])
        print_success(f"已清除容器 {container} 的 {len(exps)} 个实验")
    else:
        print_info("停止所有容器的实验")
        exps = state.get_experiments()
        if not exps:
            print_info("没有运行中的实验")
            return

        container_ids = set(exp["container_id"] for exp in exps)
        for cid in container_ids:
            container_obj = docker_client.get_container(cid)
            if container_obj:
                network_chaos.clean_network(container_obj)
                cpu_chaos.clean_cpu(container_obj)

        cleared = state.clear_all()
        print_success(f"已清除 {len(cleared)} 个实验")


@app.command("list", help="列出运行中的实验")
def list_experiments():
    print_header("运行中的实验")
    
    local_state = ChaosState()
    exps = local_state.get_experiments()
    
    if not exps:
        print_info("没有运行中的实验")
        return

    table = Table(show_header=True, header_style="bold magenta")
    table.add_column("ID")
    table.add_column("容器")
    table.add_column("类型")
    table.add_column("详情")
    table.add_column("创建时间")

    for exp in exps:
        exp_type = exp["type"]
        if exp_type == "network_delay":
            details = f"延迟: {exp['details']['delay']}"
            if exp["details"].get("jitter"):
                details += f" | 抖动: +/-{exp['details']['jitter']}"
            if exp["details"].get("correlation") is not None:
                details += f" | 相关性: {exp['details']['correlation']}%"
        elif exp_type == "network_loss":
            details = f"丢包: {exp['details']['loss_percent']}%"
        elif exp_type == "cpu_load":
            details = f"{exp['details']['workers']} 核"
        else:
            details = str(exp["details"])

        table.add_row(
            exp["id"],
            f"{exp['container_name']}",
            exp_type.replace("_", " "),
            details,
            exp["created_at"],
        )

    console.print(table)


if __name__ == "__main__":
    app()
