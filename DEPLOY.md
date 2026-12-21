# Deploy Voxel on Linux

Use a Linux host with Docker Engine, the Docker Compose v2 plugin or newer, and persistent local disk space for the original scans. Run one application instance per workspace. Compose runs the Node app as a non-root user behind Caddy. Only Caddy publishes ports. Keep this research workspace restricted to authorized users and use de-identified images.

## 1. Configure the hostname

```sh
git clone https://github.com/jingmingcn/labelx_system.git
cd labelx_system
cp .env.example .env
```

Edit `.env` before starting. Set `VOXEL_HOST` to the exact lowercase hostname users will visit, without a scheme, port or path. Set `VOXEL_BIND` to the server's intended IPv4 interface or keep `0.0.0.0` to publish on every IPv4 interface. Keep passwords and API keys out of this file.

- **Public certificates.** Set `VOXEL_TLS_MODE=public`. Point a real domain's DNS records to this host. Allow incoming TCP ports 80 and 443 for [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https). Remove stale DNS records. Use the internal option for a private network without public validation.
- **Private network.** Set `VOXEL_TLS_MODE=internal`. Use a private DNS name or a fixed LAN IPv4 address as `VOXEL_HOST`. Limit access to the intended network. Install the public CA certificate as described below.

## 2. Initialize and start

```sh
docker compose config --quiet
docker compose build app
docker compose run --rm app node scripts/init-admin.mjs
docker compose up -d --wait
docker compose ps
```

Run initialization once from an interactive terminal. Save the generated password from the terminal in a password manager. The command creates the username `admin` and refuses to overwrite existing accounts. For automation, pipe one 12–256 character password from your secret manager into `docker compose run --rm -T app node scripts/init-admin.mjs`. Skip initialization if restoring an existing workspace.

For an internal certificate, export the public root after Caddy starts.

```sh
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./voxel-root.crt
openssl x509 -in voxel-root.crt -noout -fingerprint -sha256
```

Transfer only the public root certificate to authorized devices through a trusted channel. Verify the fingerprint and install it as a trusted root according to device policy. Keep Caddy's private keys on the server.

Open `https://YOUR_HOST`. Confirm the browser trusts the connection. Sign in, change the password in the profile menu, and use Team to create users. Verify an assignment with a synthetic scan. Check `docker compose logs --tail=100 app caddy` if startup fails. For a health check, use `curl --fail https://YOUR_HOST/healthz`, adding `--cacert voxel-root.crt` for internal TLS.

## 3. Persistent storage and upgrades

| Volume | Contents |
| --- | --- |
| workspace | /data/workspace.sqlite with scans, annotations and tasks, plus accounts.json and optional provider.json |
| caddy_data | TLS certificates, keys and CA state |
| caddy_config | Caddy runtime configuration |

Keep the Compose project name stable. Named volumes survive container replacement. **Do not run `docker compose down -v` on your deployment.** That removes the named volumes. Sessions end when the app restarts. The application stores provider keys and medical images without application-level encryption. Use protected disks and encrypted backups.

Before updating, stop writes and back up all volumes. Run from this directory with a new backup path. Store the archive outside the checkout.

```sh
umask 077
backup="$HOME/voxel-backup-$(date +%Y%m%d-%H%M%S)"
mkdir -m 700 "$backup"
docker compose stop
docker compose run --rm --no-deps -T app tar -C /data -czf - . > "$backup/workspace.tar.gz"
docker compose run --rm --no-deps -T --entrypoint tar caddy -czf - -C / data config > "$backup/caddy.tar.gz"
tar -tzf "$backup/workspace.tar.gz" >/dev/null
tar -tzf "$backup/caddy.tar.gz" >/dev/null
docker compose start
```

Keep a protected copy of the deployment settings. To upgrade after a verified backup:

```sh
git pull --ff-only
docker compose pull caddy
docker compose build --pull app
docker compose up -d --wait
```

To restore, configure an **empty** deployment with the original hostname and TLS mode. Set `backup` to the trusted backup directory. Before starting services, run:

```sh
docker compose build app
docker compose run --rm --no-deps -T app tar -C /data -xzf - < "$backup/workspace.tar.gz"
docker compose run --rm --no-deps -T --entrypoint tar caddy -xzf - -C / < "$backup/caddy.tar.gz"
docker compose up -d --wait
```

For migration from an existing non-Docker Voxel host, stop the source server and archive `accounts.json`, `workspace.sqlite` and, if configured, `provider.json` from its Voxel data directory at the root of workspace.tar.gz. Transfer the archive securely. Run only the workspace restore step on the new empty deployment and let Caddy create new TLS state. Keep the source backup until sign-in, images and labels have been verified.

## Docker without Compose

Use a trusted reverse proxy you already manage. Set the exact external origin. This example binds the backend to loopback on the host.

```sh
docker build -t voxel:local .
docker volume create voxel-data
docker run --rm -it -v voxel-data:/data voxel:local node scripts/init-admin.mjs
docker run -d --name voxel --restart unless-stopped --init \
  -p 127.0.0.1:4173:4173 -v voxel-data:/data \
  -e VOXEL_ORIGIN=https://voxel.example.org voxel:local
```

Terminate TLS at the proxy, preserve Host, Origin and cookies, overwrite X-Real-IP with the client address and allow requests up to 86 MiB. Keep port 4173 private.

## Deployment test

With Node.js 22.15+ and Compose 2.24.4+ installed, run `node scripts/check-compose.mjs` from the checkout. It uses a separate random project, a loopback-only test port and a temporary private CA. It recreates the containers and verifies login, original scan bytes and annotations before removing its own test volumes.
