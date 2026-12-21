# Voxel LAN mode on macOS

Use a trusted private network. LAN mode expects a private IPv4 address on en0 and a recent OpenSSL installation. Use the other HTTPS options in the [main guide](../README.md) for different network interfaces.

From the project directory, install dependencies and prepare the server.

```sh
npm ci
npm run build
sh scripts/lan-cert.sh "$(ipconfig getifaddr en0)"
openssl x509 -in ~/.config/voxel-local/https/Voxel-LAN-CA.crt -outform der -out lan-client/Voxel-LAN-CA.cer
npm run lan
```

Keep the server running. LAN mode serves loopback on port 5173 and HTTPS on port 8443 for the en0 subnet. Stop any existing dev server before starting LAN mode.

1. On the host, open http://localhost:5173 and create the first admin account. Add users under Team and assign tasks.
2. Transfer only the public Voxel-LAN-CA.cer to approved devices through a trusted channel. Verify its SHA-256 fingerprint against the one printed during generation. Keep the server private key on the host.
3. Have each device owner trust the certificate for HTTPS, following their organization's policies. Remove trust when retiring the service.
4. On each device, open one of the HTTPS URLs printed at startup. The .local address requires local name resolution. Check the certificate and address if a warning appears. Do not bypass warnings.
5. Sign in and open My tasks. Use a synthetic task to check synchronization.

Restart with `npm run lan`. If the host address changes or the 180-day server certificate needs renewal, stop the service, move ~/.config/voxel-local/https to a protected archive, and repeat the certificate and startup commands. The script discards the temporary signing key, so clients must replace the previous trust certificate after rotation. A DHCP reservation helps keep the address stable.
