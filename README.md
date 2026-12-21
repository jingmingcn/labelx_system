# Voxel shared workspace

Voxel manages CT, MRI and X-ray labeling tasks, with team assignments, rectangle annotations and optional AI suggestions. The included scans are synthetic.

For Linux, [deploy with Docker Compose](DEPLOY.md) using the prebuilt image `ghcr.io/jingmingcn/labelx_system:latest`. [GitHub Actions](https://github.com/jingmingcn/labelx_system/actions/workflows/publish.yml) publishes AMD64 and ARM64 images on pushes to main. The guide covers registry sign-in, HTTPS, initial admin setup, persistent volumes, migration and backups. [Enable automatic deployment over SSH](SSH-DEPLOY.md) to update an existing server after publication.

For macOS LAN mode, follow the [local HTTPS setup guide](lan-client/SETUP.md). The generic deployment options below are alternatives.

Run on one host using Node 22.15+ with node:sqlite. The host's OS account owns the data. Use one server process per workspace.

## First administrator sign-in

The Docker initialization command creates the username **`admin`**. There is no shared default password. Open the HTTPS address you configured for Voxel and use the initial password for your installation.

- **Interactive Docker setup** prints a generated password once in the terminal. If you provided a password through standard input, use that password instead.
- **Server installation with a root-only password file** lets the server administrator retrieve the initial password over SSH. Substitute the SSH login and host below. The standard interactive Docker command does not create this file.

```sh
ssh user@server.example.org 'sudo cat /root/voxel-initial-password'
```

After signing in, open the profile menu and choose **Change password**. Save the new password securely and verify it works before removing any initial password file. The file does not track password changes. Use **Team → Create user** for individual accounts. Never paste passwords or deployment keys into Git, issues or chat.

For a fresh localhost installation, the setup screen lets you choose the first administrator's username and password. Redeploying preserves existing accounts.

## One-command SSH deployment setup

From a trusted workstation with GitHub CLI authenticated and the server host key verified, run the following against a healthy Compose deployment.

```sh
python3 scripts/setup-deploy.py deploy@server.example.org --domain voxel.example.org
```

Use `--sudo` if the deployment account needs passwordless sudo for Docker. The script configures a restricted deployment key and GitHub Actions secrets. See the [SSH setup guide](SSH-DEPLOY.md) for prerequisites and rotation.

## Start locally and migrate

1. Run `npm ci` if dependencies are missing, then `npm run dev`. Open http://localhost:5173 on the host. Create the first admin if prompted.
2. Sign in as an admin in the **original browser profile at its original URL**. Click **Import local tasks** above the dashboard cards if shown. Inspect the old browser data first. The import transfers original scans, including DICOM metadata. Use only de-identified data.
3. Repeat for other legacy profiles containing unique work. Existing active accounts are matched by ID. Tasks with no match go to the importing admin. Imported uploads get new task numbers. Previously edited server demos are preserved by importing a separate copy. Rerunning an interrupted import skips successful records from that browser. The old local data stays in place as a backup and is no longer updated.
4. Use Team to create users. Use a task's ellipsis button to assign it. Admins see every task. Labelers see only their assignments, can create their own tasks, and can delete their own creations while assigned. All accounts see the team directory and project names. New demo tasks initially belong to the first admin.
5. Verify a saved task, scan and labels in a second signed-in browser before retiring the old browser backup.

## Serve other devices

Stop the dev server after local setup. Run `npm run build` on the same host. The production server defaults to loopback only at http://127.0.0.1:4173. For a private network, choose one configuration below. Use a hostname that resolves to the host on every device and a certificate trusted by those devices.

### Direct HTTPS

Replace the examples with the host's name and paths to its TLS certificate chain and private key.

```sh
VOXEL_ORIGIN=https://voxel.example.org:8443 \
VOXEL_CERT=/path/to/fullchain.pem \
VOXEL_KEY=/path/to/privkey.pem npm start
```

The HTTPS listener binds to all IPv4 interfaces. Limit network access to intended devices. Open the exact configured URL on each device and sign in.

### Existing HTTPS reverse proxy

```sh
VOXEL_ORIGIN=https://voxel.example.org PORT=4173 npm start
```

Forward the whole site to 127.0.0.1:4173, preserving the original Host (including any non-default port), Origin, and cookies. Disable API caching and allow 86 MiB requests. The origin must have no trailing slash. Keep Vite private.

## Storage and recovery

The server uses ~/.config/voxel-local/workspace.sqlite for projects, tasks, original uploaded image bytes, thumbnails and saved rectangles. Synthetic images are served from public/scans.png. Accounts and provider configuration are separate private files in the same directory. Stop the server before copying the complete directory to a protected backup. Use encrypted storage. Data and provider keys are not encrypted by this app. Signing out or restarting ends sessions.

Click Save changes to commit labels. Pending AI suggestions are excluded. Dashboard data refreshes on focus and every 15 seconds while no dialog is open. After a conflict, export unsaved boxes as JSON, reopen the latest task, and reconcile changes manually. The file limit is 80 MiB per task.

Run `npm test` for isolated account, provider, workspace permission, image, migration and conflict checks. This is a research workspace without clinical validation.
