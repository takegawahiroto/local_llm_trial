#!/usr/bin/env python3
import argparse
import importlib
import tempfile
import json
import os
import sys
import subprocess

is_child = os.environ.get("IS_CHILD", "0") == "1"

args_parser = argparse.ArgumentParser(
    description="""
FastAPIアプリケーションからTypeScriptインターフェース(openapi-typescript)を生成するスクリプト
    """
)
args_parser.add_argument(
    "--app",
    type=str,
    required=True,
    help="FastAPI instance path (e.g., pkg.api.app:app)",
)
args_parser.add_argument(
    "--output",
    type=str,
    required=True,
    help="Output file path for TypeScript interfaces (e.g., ./src/api/api-spec.ts)",
)
args_parser.add_argument(
    "--openapi-typescript-version",
    type=str,
    default="latest",
    help="Set to true if this script is being called as a child process",
)

if not is_child:
    args_parser.add_argument(
        "--pyproj",
        type=str,
        required=True,
        help="Path to the Python project root (e.g., ./app/python/api)",
    )
    args_parser.add_argument(
        "--python-exec",
        type=str,
        default=".venv/bin/python",
        help="Path to the Python executable (default: '.venv/bin/python')",
    )
    args = args_parser.parse_args()
    script_path = os.path.abspath(__file__)
    subprocess.run(
        [
            args.python_exec,
            script_path,
            "--app",
            args.app,
            "--output",
            os.path.abspath(args.output),
            "--openapi-typescript-version",
            args.openapi_typescript_version,
        ],
        env={
            **os.environ,
            "IS_CHILD": "1",
            "ENVIRONMENT": "generate",
        },
        cwd=os.path.abspath(args.pyproj),
    )
else:
    args = args_parser.parse_args()

    # Add current directory to Python path
    sys.path.insert(0, os.getcwd())

    app_module, app_instance = args.app.split(":", 1)
    app = importlib.import_module(app_module).__dict__[app_instance]

    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as temp_file:
        temp_file.write(json.dumps(app.openapi()).encode("utf-8"))
        temp_file.flush()
    os.system(
        f"npx -y openapi-typescript@{args.openapi_typescript_version} {temp_file.name} --output {args.output}"
    )
