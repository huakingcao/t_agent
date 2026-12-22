import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {ROOT} from '../src/config.mjs';
if(/[\n\r%]/.test(ROOT+process.execPath+os.homedir()))throw new Error('Unsupported service path');
const unit=`[Unit]
Description=Happy paired local agent daemon
Wants=network-online.target
After=network-online.target tailscaled.service

[Service]
Type=simple
User=${os.userInfo().username}
WorkingDirectory=${ROOT}
ExecStart="${process.execPath}" "${ROOT}/runtime/happy/bin/happy.mjs" daemon start-sync
ExecStartPost="${process.execPath}" "${ROOT}/scripts/adopt-happy-sessions.mjs"
Environment="PATH=${path.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin"
Environment="HAPPY_HOME_DIR=${ROOT}/.state/happy"
Environment="HAPPY_LOCAL_CORE_ROOT=${ROOT}"
Environment="CODEX_HOME=${os.homedir()}/.codex"
Restart=on-failure
RestartSec=5
KillMode=process
UMask=0077

[Install]
WantedBy=multi-user.target
`;
const file=path.join(ROOT,'.state/happy-local-daemon.service');await fs.writeFile(file,unit,{mode:0o600});
execFileSync('sudo',['-n','install','-m','0644',file,'/etc/systemd/system/happy-local-daemon.service'],{stdio:'inherit'});
execFileSync('sudo',['-n','systemctl','daemon-reload'],{stdio:'inherit'});
// Enable for next boot; keep the already running paired daemon and its active sessions intact.
execFileSync('sudo',['-n','systemctl','enable','happy-local-daemon.service'],{stdio:'inherit'});
console.log('Happy daemon enabled for next boot; current daemon and sessions preserved.');
