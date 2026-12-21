#!/usr/bin/env python3
"""Restricted SSH command for an existing Voxel Compose installation."""
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys

IMAGE = "ghcr.io/jingmingcn/labelx_system"
COMPOSE = ["docker", "compose"]


def run(*args, tag=None):
    env = os.environ.copy()
    if tag:
        env["VOXEL_TAG"] = tag
    return subprocess.run(args, env=env, check=True, text=True,
                          stdin=subprocess.DEVNULL, stdout=subprocess.PIPE).stdout.strip()


def current():
    cid = run(*COMPOSE, "ps", "-q", "app")
    if not re.fullmatch(r"[a-f0-9]{12,64}", cid):
        raise RuntimeError("Expected one running app container in this Compose project.")
    info = json.loads(run("docker", "inspect", cid))[0]
    mounts = [m for m in info["Mounts"] if m["Destination"] == "/data"]
    if len(mounts) != 1 or mounts[0]["Type"] != "volume" or not mounts[0]["RW"]:
        raise RuntimeError("Expected a writable named volume at /data.")
    if info["State"].get("Health", {}).get("Status") != "healthy":
        raise RuntimeError("App is not healthy.")
    origin = next((s for s in info["Config"]["Env"] if s.startswith("VOXEL_ORIGIN=")), None)
    return info["Image"], mounts[0]["Name"], origin


def validate_config(tag, volume, origin):
    config = json.loads(run(*COMPOSE, "config", "--format", "json", tag=tag))
    app = config["services"]["app"]
    if app.get("image") != IMAGE + ":" + tag:
        raise RuntimeError("Expected the Voxel GHCR Compose file with VOXEL_TAG support.")
    mounts = [m for m in app["volumes"] if m["target"] == "/data"]
    if (len(mounts) != 1 or mounts[0]["type"] != "volume" or mounts[0].get("read_only")
            or config["volumes"][mounts[0]["source"]]["name"] != volume):
        raise RuntimeError("Compose would change the workspace mount. Aborting.")
    if origin != "VOXEL_ORIGIN=" + app["environment"]["VOXEL_ORIGIN"]:
        raise RuntimeError("Compose would change the configured HTTPS origin. Aborting.")


def activate(tag, expected):
    run(*COMPOSE, "up", "-d", "--no-deps", "--no-build", "--pull", "never",
        "--wait", "--wait-timeout", "120", "app", tag=tag)
    if current() != expected:
        raise RuntimeError("Image, workspace or origin verification failed.")


def deploy(command):
    if command == "check":
        _, volume, origin = current()
        validate_config("check", volume, origin)
        print("voxel-ready " + origin)
        return
    match = re.fullmatch(r"deploy (sha256:[0-9a-f]{64})", command)
    if not match:
        raise RuntimeError("Expected deploy followed by an image digest.")
    digest = match[1]
    previous = current()
    old, volume, origin = previous
    target = IMAGE + "@" + digest
    # The digest controls what Docker pulls, independently of the mutable tag.
    tag = "latest@" + digest
    rollback = "rollback-" + old.split(":")[1]
    validate_config(tag, volume, origin)
    validate_config(rollback, volume, origin)
    run("docker", "pull", target)
    image = run("docker", "image", "inspect", "--format", "{{.Id}}", target)
    if old == image:
        print("This image is already running and healthy.")
        return
    run("docker", "tag", old, IMAGE + ":" + rollback)
    try:
        activate(tag, (image, volume, origin))
    except Exception:
        print("Update failed. Restoring previous image.", file=sys.stderr)
        activate(rollback, previous)
        print("Previous image restored and healthy.", file=sys.stderr)
        raise
    print("Deployed", digest, "with the original workspace and HTTPS origin.")


def main():
    if len(sys.argv) != 2 or not Path(sys.argv[1]).is_absolute():
        raise RuntimeError("Supply the absolute Compose directory in the forced command.")
    os.chdir(sys.argv[1])
    if not all(Path(name).is_file() for name in ["compose.yaml", ".env"]):
        raise RuntimeError("Missing existing compose.yaml or .env.")
    lock = os.open(".", os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        deploy(os.environ.get("SSH_ORIGINAL_COMMAND", ""))
    finally:
        os.close(lock)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, subprocess.CalledProcessError, ValueError, KeyError) as error:
        sys.exit(str(error))
