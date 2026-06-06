from rich.console import Console
from rich.panel import Panel
from rich.text import Text

console = Console()


def print_header(title: str):
    console.print(Panel(Text(title, style="bold blue"), border_style="blue"))


def print_success(message: str):
    console.print(f"[green][+][/green] {message}")


def print_error(message: str):
    console.print(f"[red][-][/red] {message}")


def print_info(message: str):
    console.print(f"[blue][*][/blue] {message}")


def print_warning(message: str):
    console.print(f"[yellow][!][/yellow] {message}")


def print_step(step_num: int, total: int, message: str):
    console.print(f"[cyan][{step_num}/{total}][/cyan] {message}")
