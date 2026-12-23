#!/usr/bin/env bash
set -euo pipefail
command -v tailscale >/dev/null
# Serve is restricted to the tailnet. Never enable Funnel here.
sudo -n tailscale serve --bg http://127.0.0.1:3088
sudo -n tailscale serve --bg --yes --set-path /control http://127.0.0.1:3090
tailscale serve status
