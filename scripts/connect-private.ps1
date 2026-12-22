$ErrorActionPreference='Stop'
& tailscale.exe serve --bg http://127.0.0.1:3088
if($LASTEXITCODE -ne 0){throw 'Tailscale Serve failed; sign in and enable tailnet HTTPS first.'}
& tailscale.exe serve status
