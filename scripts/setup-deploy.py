#!/usr/bin/env python3
"""Provision a restricted SSH deploy key from an authenticated workstation."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from contextlib import contextmanager

REPO = "jingmingcn/labelx_system"
ENV = "production"
HERE = Path(__file__).resolve().parent
NAMES = ("DEPLOY_HOST", "DEPLOY_USER", "DEPLOY_PORT", "DEPLOY_KNOWN_HOSTS", "DEPLOY_SSH_KEY")


def run(*cmd, data=None):
    result = subprocess.run(cmd, input=data or "", text=True, stdout=subprocess.PIPE, check=True)
    return result.stdout.strip()


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def host_entry(host, port, known):
    alias = host if port == 22 else f"[{host}]:{port}"
    matches = run("ssh-keygen", "-F", alias, "-f", str(known))
    for line in matches.splitlines():
        fields = line.split()
        if len(fields) >= 3 and fields[1] == "ssh-ed25519":
            return f"{alias} ssh-ed25519 {fields[2]}"
    raise RuntimeError("Verify the server's Ed25519 host key and add it to known_hosts first.")


def preflight(rotate):
    endpoint = f"repos/{REPO}/environments/{ENV}"
    policies = json.loads(run("gh", "api", endpoint + "/deployment-branch-policies"))
    require(policies["total_count"] == 1 and policies["branch_policies"][0]["name"] == "main"
            and policies["branch_policies"][0]["type"] == "branch",
            "The production environment must be restricted to the main branch.")
    existing = json.loads(run("gh","secret","list","--repo",REPO,"--env",ENV,"--json","name"))
    require(rotate or not any(item["name"] in NAMES for item in existing),
            "Production secrets already exist. Use --rotate to replace the deployment settings.")


def enable(value):
    run("gh","variable","set","DEPLOY_ENABLED","--repo",REPO,"--body",value)


def configure(values):
    enable("false")
    for name in NAMES:
        run("gh","secret","set",name,"--repo",REPO,"--env",ENV,data=values[name])
    enable("true")


def ssh_args(user, host, port, pins, identity=None, restricted=False):
    args=["ssh","-T","-p",str(port),"-l",user,"-o","StrictHostKeyChecking=yes",
          "-o","BatchMode=yes","-o","ConnectTimeout=15","-o","ClearAllForwardings=yes",
          "-o","HostKeyAlgorithms=ssh-ed25519","-o","GlobalKnownHostsFile=/dev/null",
          "-o",f"UserKnownHostsFile={pins}","-o","ControlPath=none"]
    if identity:
        args.extend(["-i",str(identity),"-o","IdentitiesOnly=yes"])
    if restricted:
        args.extend(["-F","/dev/null"])
    return [*args,host]


@contextmanager
def restricted_key(ssh, payload):
    installer = (HERE/"provision-key.py").read_text()
    def remote(action):
        script = "payload = "+repr({**payload,"action":action})+"\n"+installer
        return run(*ssh, "/usr/bin/python3 -I -", data=script)
    remote("install")
    try:
        yield
    except BaseException:
        remote("remove")
        raise
    remote("finish")


def setup(args):
    user,host=args.target.split("@")
    require(re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_.-]*",user) and
            re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.-]*",host),"Expected user@hostname or user@IPv4.")
    require(0<args.port<=65535,"Invalid SSH port.")
    require(re.fullmatch(r"/[a-zA-Z0-9_./-]+",args.directory) and ".." not in args.directory,
            "Use an absolute Compose directory without spaces or '..'.")
    require(re.fullmatch(r"[a-z0-9][a-z0-9.-]+",args.domain),"Use a lowercase domain without a scheme.")
    pin=host_entry(host,args.port,args.known_hosts)
    preflight(args.rotate)
    with tempfile.TemporaryDirectory(prefix="voxel-key-") as tmp:
        key=Path(tmp)/"deploy"
        pins=Path(tmp)/"known_hosts"
        pins.write_text(pin+"\n")
        admin=ssh_args(user,host,args.port,pins,args.identity)
        run("ssh-keygen","-q","-t","ed25519","-N","","-C","voxel-actions","-f",str(key))
        payload=dict(directory=args.directory,domain=args.domain,sudo=args.sudo,rotate=args.rotate,
                     helper=(HERE/"deploy.py").read_text(),public=key.with_suffix(".pub").read_text().strip())
        with restricted_key(admin,payload):
            restricted=ssh_args(user,host,args.port,pins,key,True)
            reply=run(*restricted,"check")
            require(reply=="voxel-ready VOXEL_ORIGIN=https://"+args.domain,
                    "The restricted key could not verify the requested HTTPS origin.")
            print("Restricted key verified. Updating production secrets through gh.")
            configure(dict(DEPLOY_HOST=host,DEPLOY_PORT=str(args.port),DEPLOY_USER=user,
                           DEPLOY_KNOWN_HOSTS=pin,DEPLOY_SSH_KEY=key.read_text()))
    print("Deployment enabled for main. The temporary private key has been removed.")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target",help="Existing SSH login, e.g. deploy@example.org")
    parser.add_argument("--domain",required=True,help="Existing Voxel hostname")
    parser.add_argument("--directory",default="/opt/voxel")
    parser.add_argument("--port",type=int,default=22)
    parser.add_argument("--identity",type=Path,help="Existing SSH identity for provisioning only")
    parser.add_argument("--known-hosts",type=Path,default=Path.home()/".ssh/known_hosts")
    parser.add_argument("--sudo",action="store_true",help="Use the account's existing passwordless sudo for Docker")
    parser.add_argument("--rotate",action="store_true",help="Replace deployment secrets and retire the old managed key on this server")
    try:
        setup(parser.parse_args())
    except subprocess.CalledProcessError as exc:
        sys.exit(f"{exc.cmd[0]} failed (exit {exc.returncode}). Check access and re-run with --rotate if secrets were partially written.")
    except (RuntimeError,ValueError,OSError) as exc:
        sys.exit(str(exc))
