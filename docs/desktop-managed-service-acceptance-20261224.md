# Managed desktop service acceptance — 2026-12-24

Release remains blocked. This records scoped implementation evidence, not completion of the product.

## Implemented

Protected installation metadata binds the desktop UI to the exact installed workstation state and interactive owner. Windows uses an owner SID; Linux uses the numeric UID. Wrong-owner/platform metadata and malformed paths are rejected. The UI attaches to the existing workstation controller and product system tunnel instead of spawning duplicate adapters or a second network identity. Closing the UI preserves both services. Explicit network disconnect changes the installed core's preferences without terminating the supervisor.

The Linux privileged installer packages and registers separate system network and unprivileged graphical workstation units. The installation is required to be root-owned under `/opt/tars-agent/`; runtime components are verified. Registration removal preserves pairing and task data. Both platform installers now wait for authenticated workstation health and product network LocalAPI readiness before reporting success. An initial actual reinstall test exposed the startup race this check addresses.

## Actual isolated Ubuntu acceptance

Official Ubuntu 24.04 cloud image, SHA256 `8b30889c4dd7210ebb9a875fb57ea0a678064afcbeea2c73fc921352dacf8757`, KVM virtual machine, two CPUs, 3 GiB RAM. An owned Xvfb :98 is the graphical target. No host desktop or routing was used. No tailnet account was joined.

- Installed the actual packaged Electron application and staged Python, browser, adapter and product network core under a root-protected installation.
- Ran the packaged Linux installer: both systemd roles became active; the actual `tarsagent0` TUN existed.
- Ordinary-user authenticated installed client exercised health, pause, configuration, resume and manual restart. Pairing identity remained unchanged.
- Killed both service main processes with SIGKILL: systemd restarted both, each recording `NRestarts=1` and new PIDs.
- Rebooted the guest: network and graphical workstation roles automatically became active. Workstation configuration and recovery ledger hashes were preserved. `server.json` correctly changed because it records the new process PID/time; it is not persistent identity.
- Launched the packaged Electron UI through Playwright inside guest :98: read live workstation status and attached the UI to the installed system network core. Closing the UI left both services active. Verified one product network child by its exact executable command.
- Uninstalled both registrations: system/user unit files were removed; pairing identity hash was unchanged.
- Reinstalled: pairing identity and healthy controller recovered. Retested the installer readiness fix: the immediate authenticated health check succeeded after the installer returned.
- Recovery rate limiting rejected excess restarts instead of entering an unbounded restart loop. This is expected behavior, not a failed recovery.

Private receipts, screenshot, VM state and installation logs remain under `.state/linux-vm/`; none are committed.

## Still required

Windows full packaged installer/interactive-user acceptance, update/rollback and fault coverage remain incomplete. The new Windows registration/readiness changes have syntax validation, not full runtime verification yet. The desktop UI remains explicitly gated as an architecture prototype. Native Android live-video interaction performance remains below its required P95 threshold; no APK is released. Broader final-client functionality, network, UI, signed-build and exact-commit CI gates still apply.
