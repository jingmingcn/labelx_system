# Automatic deployment over SSH

The [publish workflow](https://github.com/jingmingcn/labelx_system/actions/workflows/publish.yml) builds and tests the image on main and verifies the AMD64 and ARM64 manifest in GHCR. Once enabled, a separate GitHub Actions job sends the verified image digest to the Linux host over SSH. The job skips superseded commits. Keep main and the production environment restricted to trusted maintainers.

## One-command setup

Run this from the checkout on a trusted administration computer with Python 3.9+, OpenSSH and GitHub CLI. The Linux host should already have one healthy Voxel Compose app, an existing `.env` and a named workspace volume. The SSH user must be able to run Docker directly or through existing non-interactive sudo. The script does not start containers, change the firewall or edit application settings.

1. Sign in with `gh auth login` using an account allowed to manage Actions environment secrets and repository variables for `jingmingcn/labelx_system`.
2. Verify the Linux host's Ed25519 fingerprint through an independent trusted channel. Connect once with the normal administration key so the verified entry is in `~/.ssh/known_hosts`. The script does not trust a new key automatically.
3. Run the command below with your SSH target and Voxel browser hostname. The default directory is `/opt/voxel` and the default SSH port is 22.

```sh
python3 scripts/setup-deploy.py deploy@server.example.org --domain voxel.example.org
```

Use `--directory /absolute/path`, `--port 2222`, `--identity ~/.ssh/admin_key` or `--known-hosts /path/to/known_hosts` if needed. Add `--sudo` only when Docker requires passwordless sudo. In that mode the helper is root-owned under `/usr/local/bin`. The forced SSH command uses sudo only to run the helper. No sudo rules or group memberships are changed.

The script checks the production environment's main-only branch policy, generates a temporary Ed25519 key pair, installs a forced command and verifies the running app's health, mount and origin over a second connection. It disables automatic deployment while setting all five environment secrets via GitHub CLI standard input, then enables it. The private key is removed locally when setup exits. No SSH credentials belong in the checkout or workflow YAML.

Existing deployment settings require explicit `--rotate`. On the same host the old managed key is retired after success. Revoke obsolete keys separately if changing hosts. If secret upload is interrupted, inspect the environment, rerun with `--rotate` and verify deployment with a workflow run. The setup command itself does not publish a new image.

## Manual alternative

## Prepare the existing host

Start with a [working Compose installation](DEPLOY.md). Take a protected backup before the first rollout and before changes to the database format. Use the existing Compose directory and project name. The example below assumes `/opt/voxel`. Replace that path everywhere with your actual absolute path.

The Linux account needs Python 3.9+, Docker Compose v2 with `--wait`, access to Docker and permission to pull the package. Docker access is privileged. Use a dedicated account and a dedicated restricted SSH key. If GHCR requires login, configure it under that Linux account. The SSH host must be reachable from the Actions runner. A private LAN address alone will not work from a GitHub-hosted runner.

On the server, run these checks as the deployment account:

```sh
cd /opt/voxel
docker compose ps
VOXEL_TAG=check docker compose config --images
```

Check for one healthy app and `ghcr.io/jingmingcn/labelx_system:check`. The script requires an existing `.env` and `compose.yaml` with `VOXEL_TAG` support. If you usually pass `-p` to Compose, set the same `COMPOSE_PROJECT_NAME` in the server's `.env` first. The helper refuses a missing app, a changed workspace mount, or a different HTTPS origin.

Copy [scripts/deploy.py](scripts/deploy.py) from a reviewed checkout to the server. Install it separately from the running application so an image update cannot change the SSH command. For example, from the checkout on the server:

```sh
sudo install -o root -g root -m 0755 scripts/deploy.py /usr/local/bin/voxel-deploy
```

## Authorize one deployment key

On a trusted administration machine, create a new key dedicated to this workflow. Keep it outside the repository.

```sh
ssh-keygen -t ed25519 -N '' -f "$HOME/.ssh/voxel-actions" -C voxel-actions
```

Append **one line** to the Linux deployment account's `~/.ssh/authorized_keys`. Replace the sample public key portion with the full contents of `voxel-actions.pub`. Keep the restriction and forced command. Preserve other entries.

```text
restrict,command="/usr/bin/python3 -I /usr/local/bin/voxel-deploy /opt/voxel" ssh-ed25519 REPLACE_WITH_PUBLIC_KEY voxel-actions
```

The helper accepts a read-only `check` or `deploy sha256:<64 lowercase hex digits>` and fixes the repository to Voxel. It never executes shell text supplied by the client. Protect the deployment directory against writes by other users.

## Configure GitHub

Open **production** in [repository settings](https://github.com/jingmingcn/labelx_system/settings/environments). This repository already limits deployments to main. For a fork, create the environment and restrict it to main first. Required reviewers, if configured, will pause each deploy pending approval. Add these **environment secrets**:

| Secret | Value |
| --- | --- |
| DEPLOY_HOST | Reachable server hostname or IPv4 address, without a scheme or port |
| DEPLOY_USER | Linux deployment username |
| DEPLOY_PORT | Optional SSH port, defaults to 22 |
| DEPLOY_SSH_KEY | Complete private key from the trusted administration machine, including both header lines |
| DEPLOY_KNOWN_HOSTS | Verified OpenSSH known_hosts entry matching the exact hostname and port |

Get the server's public host key from a trusted server console, for example with `cat /etc/ssh/ssh_host_ed25519_key.pub`. Prefix its key type and base64 value with the hostname. Use `server.example.org ssh-ed25519 AAAA...` for port 22, or `[server.example.org]:2222 ssh-ed25519 AAAA...` for a custom port. Do not use an unverified scan from a workflow run.

To upload the private key without putting its contents in a command, use the GitHub CLI on the trusted administration machine:

```sh
gh secret set DEPLOY_SSH_KEY --env production --repo jingmingcn/labelx_system < "$HOME/.ssh/voxel-actions"
```

Finally set the **repository variable** [DEPLOY_ENABLED](https://github.com/jingmingcn/labelx_system/settings/variables/actions) to `true`. It must be a repository variable because GitHub evaluates the job condition before loading environment secrets. Start the first deployment manually from **Actions → Publish Docker image → Run workflow → main**, or push to main.

## Operation and rollback

- The workflow serializes production releases. A server-side lock prevents overlapping updates. A failed pull leaves the current app running.
- Only the app is recreated, with the exact digest. Compose uses the original workspace volume and leaves Caddy running. No Git checkout, admin initialization, configuration edits or volume deletion run on the server. The app restart ends sessions. Save pending labels before a rollout.
- A failed health check or container verification triggers a rollback to the locally tagged previous image. The job still fails so you can investigate. Image rollback does not revert database writes or undo schema changes. Maintain separate encrypted backups.
- The image override applies to this deployment only. A later manual Compose update uses the server's own `VOXEL_TAG`. Changes to the helper, Caddy or Compose configuration require a separate reviewed update on the host.
- Verify the Actions run and `docker compose ps` on the host, then sign in and inspect a saved task. Set `DEPLOY_ENABLED=false` to pause automated deployment without disabling publication. To revoke the key, remove its single authorized_keys entry and the corresponding GitHub secret.
