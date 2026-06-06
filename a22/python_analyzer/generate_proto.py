import subprocess
import sys
import os

def generate():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    proto_file = os.path.join(script_dir, "..", "proto", "plc_data.proto")
    proto_dir = os.path.join(script_dir, "..", "proto")
    out_dir = os.path.join(script_dir, "proto")

    os.makedirs(out_dir, exist_ok=True)

    result = subprocess.run(
        [
            sys.executable, "-m", "grpc_tools.protoc",
            f"--proto_path={proto_dir}",
            f"--python_out={out_dir}",
            proto_file,
        ],
        capture_output=True,
        text=True,
    )

    if result.returncode != 0:
        print(f"protoc failed:\n{result.stderr}")
        sys.exit(1)

    init_file = os.path.join(out_dir, "__init__.py")
    if not os.path.exists(init_file):
        with open(init_file, "w") as f:
            pass

    print(f"Proto files generated in {out_dir}")


if __name__ == "__main__":
    generate()
