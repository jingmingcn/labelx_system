"""Server half of setup-deploy.py. Receives the helper and a public key only."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile


def atomic(path, body):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as staging:
        staging.write(body)
    os.replace(staging.name, path)


def provision(settings, home):
    public = settings["public"]
    if not re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/=]+ voxel-actions", public):
        raise ValueError("Invalid deployment public key.")
    directory = settings["directory"]
    if not re.fullmatch(r"/[A-Za-z0-9_./-]+", directory) or ".." in directory:
        raise ValueError("Unsafe Compose path.")
    ssh = home / ".ssh"
    ssh.mkdir(mode=0o700, exist_ok=True)
    if ssh.is_symlink():
        raise RuntimeError("Use a regular .ssh directory.")
    auth = ssh / "authorized_keys"
    if auth.is_symlink() or (auth.exists() and not auth.is_file()):
        raise RuntimeError("Use a regular authorized_keys file.")
    lock = os.open(ssh, os.O_RDONLY)
    fcntl.flock(lock, fcntl.LOCK_EX)
    try:
        content = auth.read_bytes() if auth.exists() else b""
        lines = content.splitlines(keepends=True)
        marker = b" voxel-actions-managed-labelx"
        managed = [line for line in lines if line.rstrip().endswith(marker)]
        ident = public.split()[1].encode()
        def ours(line):
            return b" "+ident+b" " in line
        if settings["action"] == "remove":
            if any(ours(line) for line in managed):
                atomic(auth,b"".join(line for line in lines if line not in managed or not ours(line)))
            return
        if settings["action"] == "finish":
            if not any(ours(line) for line in managed):
                raise RuntimeError("New key missing.")
            if settings["rotate"] and len(managed)>1:
                atomic(auth,b"".join(line for line in lines if line not in managed or ours(line)))
            return
        if settings["action"] != "install" or (managed and not settings["rotate"]):
            raise RuntimeError("Managed key already present. Use --rotate to replace it.")
        code = settings["helper"].encode()
        digest = hashlib.sha256(code).hexdigest()[:20]
        if settings["sudo"]:
            path = "/usr/local/bin/voxel-deploy-"+digest
            subprocess.run(["sudo","-n","install","-o","root","-g","root","-m","0755",
                            "/dev/stdin",path],input=code,check=True)
            prefix = 'sudo -n /usr/bin/env "SSH_ORIGINAL_COMMAND=$SSH_ORIGINAL_COMMAND" '
        else:
            path = str(ssh / ("voxel-deploy-"+digest))
            if not re.fullmatch(r"/[A-Za-z0-9_./-]+",path):
                raise ValueError("Unsupported home path.")
            atomic(Path(path),code)
            prefix = ""
        command = prefix+"/usr/bin/python3 -I "+path+" "+directory
        forced = command.replace('"', '\\"')
        entry = ('restrict,command="'+forced+'" ssh-ed25519 ').encode()+ident+marker+b"\n"
        atomic(auth,content+(b"\n" if content and not content.endswith(b"\n") else b"")+entry)
    finally:
        os.close(lock)


if __name__ == "__main__":
    provision(payload, Path.home())
