# Voxel shared workspace

Voxel manages CT, MRI and X-ray labeling tasks, with team assignments, patient studies, slice annotations and optional AI suggestions. The included scans are synthetic.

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

## DICOM folder import

In **Patients → Import DICOM folder**, choose a de-identified directory. The browser scans its subfolders locally, including files without extensions. Check the proposed groups, any skipped files and the 2D or 3D status before choosing **Import selected**. Each selected series becomes a task in the chosen project with the same assignee and due date. Patient IDs are stored as supplied. Original files can include identifying metadata and burned-in text.

- Voxel groups by Patient ID, Study Instance UID and Series Instance UID, independent of directory structure. Missing grouping identifiers are skipped. Files with repeated instances or inconsistent acquisition planes in a series require review before import. A visible matching study is reused. Re-importing a series skips it and leaves existing labels intact. Use a complete folder on the first import because later imports do not append slices.
- Compatible CT and MR stacks are sorted and reconstructed one at a time. The task thumbnail is a rendering of the volume. Open **3D volume** to rebuild an interactive preview from the stored original frames. Preview resolution is capped at 256 samples per axis. Single images, DX/CR and orderable stacks that fail the 3D geometry checks remain 2D. Check spacing in the viewer when calibration is incomplete.
- A failed series does not undo completed imports. Review the results, correct problems and select the folder again to retry. Folder selection requires browser support for directory uploads.

## Patient and series labeling

Choose **中** at sign-in or in the navigation bar to switch to Simplified Chinese. Choose **En** to switch back to English. Each browser remembers its own language. The switch reloads the workspace.

1. In **Patients → Import series**, enter a project, coded patient ID, exam reference and series name. You can record the exam date and a de-identified diagnosis. A patient code groups exams within one project.
   - Use **New exam** on the patient page for another visit. Upload its first series to create the exam. A repeated reference or diagnosis does not merge visits.
   - Use **Add series** on an exam for another sequence from that visit. DICOM series with different Study Instance UIDs require separate exams. The exam creator or an admin can use **Edit exam** to update the shared reference, date and diagnosis.
   - Select **3D volume** on a multi-slice CT or MRI series to reconstruct its ordered slices. Each series has independent assignments, annotations and segmentation. Voxel never combines slices from separate series into one volume.
   - Existing series are grouped on first launch by project, patient and DICOM study UID, falling back to the previous study reference when the UID is missing. Deleting the last series removes its exam.
2. Select one series per upload, up to 10,000 frames. Use only de-identified images. Voxel stores original metadata and pixels. It does not remove identifiers. Check for burned-in text before sharing images.
3. Use single-frame or multi-frame monochrome 8-bit or 16-bit DICOM. Supported encodings include native uncompressed pixels, RLE, JPEG Baseline, JPEG Lossless, JPEG-LS and JPEG 2000. Slices are sorted by image position along the acquisition normal, falling back to unique instance numbers when spatial tags are absent. Separate echoes and temporal phases. Numbered PNG/JPEG files are sorted by filename. Existing single images remain usable. Edit an unlinked task to add a patient code and study.
4. Open **Label**. Scroll or use arrow keys to move through slices. Ctrl + wheel zooms. Use pan, inversion, window/level, playback and CT presets as needed. Draw boxes, ellipses, points, polygons, freehand contours or brush masks. The eraser affects brush strokes. Press Enter to finish a polygon or Esc to cancel drawing. For angles click three points with the vertex second. Distances and areas use DICOM Pixel Spacing when present and pixel units otherwise.
5. **Copy previous** appends the preceding slice’s marks. Verify them before selecting **Reviewed**. **Save changes** stores annotations, reviewed slices and task status together. Status is a separate manual decision. **Export JSON** includes all slices and zero-based coordinates. **Mask PNG** combines filled regions and brush strokes for the current slice into a binary mask.

Only admins can change the shared provider, API key, model and compatible API base URL under **LLM settings**. AI labeling sends the current rendered slice and prompt to the configured provider after consent. Check the prompt, which starts with the task name. Changing slices discards pending suggestions.

### Multi-frame DICOM and 3D reconstruction

Voxel decodes files in the browser using locally bundled codecs. Enhanced CT and MR imports read shared and per-frame functional groups for position, orientation, spacing, rescale and window settings. A multi-frame object is stored once. Each logical slice has its own annotations and review state. JSON exports include the original one-based DICOM frame number and the zero-based slice index, which may differ after spatial sorting.

For a CT or MRI stack open **Label → 3D reconstruction**. Drag to rotate and scroll to zoom. Choose volume rendering or maximum intensity projection (MIP). Adjust threshold, opacity or the stack clipping plane. **Back to slices** returns to your original annotation session. Rendering uses reconstructed image intensities, independent of the current slice window. It does not send data to an AI provider.

- For responsive previews, each volume axis is sampled at up to 256 voxels. Larger series may omit fine detail. Measurements and labels belong on the original slices.
- Use a single spatial acquisition with uniform spacing. The viewer checks available geometry and rejects detected mixed phases, repeated positions, gantry shear and nonuniform stacks for 3D. Multi-frame sequences without usable spatial information can be reviewed in frame order. Some stacks with incomplete spacing use approximate proportions and show a warning. Axes follow the source stack.
- Supported compressed transfer syntax suffixes under `1.2.840.10008.1.2` are `.4.50`, `.4.57`, `.4.70`, `.4.80`, `.4.81`, `.4.90`, `.4.91` and `.5`. Color, video, JPEG Extended, HTJ2K and 4D reconstruction are unsupported.
- This research viewer has no clinical validation. Verify ordering, calibration and annotations independently.

### Multiplanar reconstruction and 3D segmentation

Open a CT or MRI series with at least two slices and choose **Label → MPR · 3D segmentation** (多平面重建 · 三维分割). Use de-identified data. This is a research tool.

1. In **Navigate**, drag the shared crosshair in any view. Scroll over a plane or move its slider to step through it. Use **Center** to jump to the middle. Window width and level apply to all views.
2. With calibrated DICOM orientation and ordered image positions, the views show axial, coronal and sagittal reformats with LPS direction markers. If geometry is incomplete the panels use stack XY, XZ and YZ coordinates without anatomical markers. Check the orientation and spacing warning before painting.
3. Choose **Add label**, enter a name and click **Apply**. Up to eight color-coded labels share a single native-resolution voxel map. **3D brush** paints a sphere along your stroke, including neighboring slices within the radius. The radius is in millimeters with calibrated spacing and approximate units otherwise. Painting replaces previous labels. **Eraser** removes only the active label. Undo and redo apply to strokes within this MPR session.
4. Drag the 3D label preview to rotate it. The preview fits the occupied mask. Inspect the original slices for detail. **Back to slices** keeps edits in the viewer and returns to the crosshair’s source slice. Toggle the overlay with **3D labels**. Existing 2D annotations stay separate.
5. **Save changes** in either view commits the mask, 2D annotations, review flags and task status together. Saving checks the assignment and task revision. If another user has saved a newer version, export your draft as JSON before reopening the task.

MPR needs a uniform spatial stack with at most 134,217,728 voxels and enough browser memory for a floating-point intensity volume and a one-byte label map. Reformatting uses trilinear intensity sampling and nearest-neighbor labels. The combined annotation request limit is 24 MiB. **Export JSON** includes dimensions and segmentation labels. For each zero-based source slice `z`, `runs` contains repeated triples of zero-based row-major start offset, length, and one-based label ID. Unlisted voxels are background. **Mask PNG** combines the current slice’s filled 2D regions and 3D labels into one binary image.

### Importing and exporting 3D masks

Open **Label → MPR · 3D segmentation → Import / export masks** (导入 / 导出掩膜) on the original CT or MR series. Conversion runs in the browser at the original voxel resolution. File exchange requires a uniform DICOM stack with pixel spacing, image orientation and per-slice positions. It is unavailable for approximate stack geometry.

- **Import** a binary DICOM SEG file, a NIfTI-1 file (`.nii`) or a gzip-compressed NIfTI-1 file (`.nii.gz`). Check the source patient and study yourself, especially with NIfTI, where matching geometry alone cannot identify the patient. Review the label names and voxel counts. Choose **Replace 3D labels** to replace the draft and clear stroke history. Inspect all three planes, then choose **Save changes**. Existing 2D marks remain separate.
- **Export** the current 3D labels, including unsaved edits, using the corresponding format button. If the browser blocks the automatic download, use the file link in the dialog. Export existing masks before replacing them if you need a backup. The separate 2D marks are excluded.
- **DICOM SEG** uses uncompressed binary frames with segment names, original DICOM orientation, pixel spacing, positions, study and frame of reference, source instance references and one-based frame numbers for multi-frame sources. Exports create new series and instance UIDs and use local region codes. Imported clinical terminology, display colors and algorithm metadata are not round-tripped. Source UIDs and label text can be identifying. Use de-identified data only.
- **NIfTI** uses a 3D integer label map with zero for background. Export writes scanner RAS coordinates in millimeters in both sform and qform and stores label names in a comment extension. Other viewers may ignore that extension. Import uses sform when present, otherwise qform, and requires declared spatial units. Equivalent axis flips and permutations are reordered without resampling. External labels above eight are mapped to compact IDs and their original numbers appear in the generated names.
- Up to eight non-overlapping labels are supported. Fractional, compressed and overlapping SEG objects, mismatched image grids, 4D masks and masks requiring registration are unsupported. The import size limit is the smaller of 512 MiB or eight bytes per source voxel plus 32 MiB, including after decompression. The existing 24 MiB limit on saved annotations still applies.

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

The server uses ~/.config/voxel-local/workspace.sqlite for projects, tasks, original uploaded image bytes, thumbnails and saved annotations and review progress. Synthetic images are served from public/scans.png. Accounts and provider configuration are separate private files in the same directory. Stop the server before copying the complete directory to a protected backup. Use encrypted storage. Data and provider keys are not encrypted by this app. Signing out or restarting ends sessions.

Click Save changes to commit labels. Pending AI suggestions are excluded. Dashboard data refreshes on focus and every 15 seconds while no dialog is open. After a conflict, export unsaved annotations as JSON, reopen the latest task, and reconcile changes manually. Single images are limited to 80 MiB. Multi-frame DICOM files up to 512 MiB use 16 MiB chunks above 80 MiB. The browser reassembles the source file in memory. Each frame is limited to 32 megapixels.

Run `npm test` for isolated account, provider, workspace permission, image, migration and conflict checks. This is a research workspace without clinical validation.
