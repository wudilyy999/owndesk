"""Pinned plugin dependency preparation using stdlib TOML, venv and pip."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tomllib


def write_json(file, value):
    temporary = file.with_suffix(".partial")
    temporary.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    temporary.replace(file)


def prepare(request, root):
    project_file = root / "pyproject.toml"
    document = tomllib.loads(project_file.read_text()) if project_file.exists() else {}
    project = document.get("project", {})
    requirements = list(
        dict.fromkeys(
            [*request.get("python_requirements", []), *project.get("dependencies", [])]
        )
    )
    from pip._vendor.packaging.specifiers import SpecifierSet

    constraint = SpecifierSet(project.get("requires-python", ""))
    version = f"{sys.version_info.major}.{sys.version_info.minor}"
    interpreter = Path(sys.executable)
    if version not in constraint:
        candidate = next(
            (f"3.{minor}" for minor in range(14, 10, -1) if f"3.{minor}" in constraint),
            None,
        )
        if candidate is None:
            raise RuntimeError(
                "Plugin requires an unavailable Python version: " + str(constraint)
            )
        bootstrap = root / ".pa-python/bootstrap"
        bootstrap.parent.mkdir(parents=True, exist_ok=True)
        if not (bootstrap / "bin/uv").exists():
            subprocess.run(
                [sys.executable, "-m", "venv", str(bootstrap)], check=True, timeout=60
            )
            subprocess.run(
                [
                    str(bootstrap / "bin/python"),
                    "-m",
                    "pip",
                    "install",
                    "--disable-pip-version-check",
                    "uv==0.8.22",
                ],
                check=True,
                timeout=180,
                stdout=sys.stderr,
            )
        uv = bootstrap / "bin/uv"
        environment = {
            **os.environ,
            "UV_PYTHON_INSTALL_DIR": str(root / ".pa-python/runtimes"),
        }
        subprocess.run(
            [str(uv), "python", "install", candidate],
            check=True,
            timeout=300,
            env=environment,
            stdout=sys.stderr,
        )
        interpreter = Path(
            subprocess.check_output(
                [str(uv), "python", "find", "--managed-python", candidate],
                env=environment,
                text=True,
            ).strip()
        )
        version = candidate
    build = document.get("build-system")
    if not requirements and not build and interpreter == Path(sys.executable):
        return None
    recipe = json.dumps(
        {"requirements": requirements, "project": document}, sort_keys=True
    )
    key = hashlib.blake2b(recipe.encode(), digest_size=8).hexdigest()
    environment = root / ".pa-python" / (version + "-" + key)
    python = environment / "bin/python"
    ready = environment / "ready.json"
    import fcntl

    environment.parent.mkdir(parents=True, exist_ok=True)
    with (environment.parent / (environment.name + ".lock")).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if ready.exists():
            return python
        subprocess.run(
            [
                str(interpreter),
                "-m",
                "venv",
                "--system-site-packages",
                str(environment),
            ],
            check=True,
            timeout=60,
        )
        plan = environment / "requirements.txt"
        plan.write_text("\n".join(requirements) + "\n")
        log_file = environment / "install.log"
        with log_file.open("w", encoding="utf-8") as log:
            if requirements:
                installed = subprocess.run(
                    [
                        str(python),
                        "-m",
                        "pip",
                        "install",
                        "--no-input",
                        "--disable-pip-version-check",
                        "-r",
                        str(plan),
                    ],
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    timeout=480,
                )
                if installed.returncode:
                    raise RuntimeError(
                        "Python dependency preparation failed: "
                        + log_file.read_text()[-4000:]
                    )
            if build:
                installed = subprocess.run(
                    [
                        str(python),
                        "-m",
                        "pip",
                        "install",
                        "--no-input",
                        "--disable-pip-version-check",
                        "--no-deps",
                        str(root),
                    ],
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    timeout=480,
                )
                if installed.returncode:
                    raise RuntimeError(
                        "Plugin project build failed: " + log_file.read_text()[-4000:]
                    )
        resolved = subprocess.run(
            [
                str(python),
                "-m",
                "pip",
                "list",
                "--local",
                "--format=json",
                "--disable-pip-version-check",
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        write_json(
            ready,
            {
                "python": version,
                "requirements": requirements,
                "project": project.get("name"),
                "resolved": json.loads(resolved.stdout),
            },
        )
        return python
