import path from 'node:path';
const quoted=value=>'"'+value.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('%','%%')+'"';
function absolute(value){if(typeof value!=='string'||!path.posix.isAbsolute(value)||/[\r\n\0]/.test(value))throw new Error('Absolute single-line service path required');return value}
/** Installation preview only. Writing system service files is owned by the installer. */
export function linuxServicePlan({installDirectory,userStateDirectory,userId,display=':0',xauthority}){
 absolute(installDirectory);absolute(userStateDirectory);absolute(xauthority);
 if(!Number.isInteger(userId)||userId<1||!/^:\d+(?:\.\d+)?$/.test(display))throw new Error('Invalid workstation session identity');
 const electron=path.posix.join(installDirectory,'tars-agent-desktop');
 const entry=path.posix.join(installDirectory,'resources/tars-service/desktop-service.mjs');
 const runtime=path.posix.join(installDirectory,'resources/tars-runtime');
 const common=['Type=simple','Environment=ELECTRON_RUN_AS_NODE=1','Restart=on-failure','RestartSec=3','TimeoutStopSec=15','UMask=0077'];
 const network=['[Unit]','Description=HkAagent private network','After=network-online.target','Wants=network-online.target','StartLimitIntervalSec=300','StartLimitBurst=5','','[Service]',...common,
  'StateDirectory=tars-agent-network','StateDirectoryMode=0700','RuntimeDirectory=tars-agent-network','RuntimeDirectoryMode=0755',
  'ExecStart='+[electron,entry,'network',runtime,'/var/lib/tars-agent-network','/run/tars-agent-network/core.sock',String(userId)].map(quoted).join(' '),
  'ProtectHome=read-only','ProtectSystem=strict','ReadWritePaths=/var/lib/tars-agent-network /run/tars-agent-network','PrivateTmp=true','NoNewPrivileges=true',
  'CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW','AmbientCapabilities=CAP_NET_ADMIN CAP_NET_RAW','','[Install]','WantedBy=multi-user.target',''].join('\n');
 const user=['[Unit]','Description=HkAagent workstation user session','ConditionEnvironment=DISPLAY','After=graphical-session.target','PartOf=graphical-session.target','StartLimitIntervalSec=300','StartLimitBurst=5','','[Service]',...common,
  'PassEnvironment=DISPLAY XAUTHORITY',
  'ExecStart='+[electron,entry,'workstation',runtime,userStateDirectory].map(quoted).join(' '),
  'NoNewPrivileges=true','','[Install]','WantedBy=graphical-session.target',''].join('\n');
 const gateway=['[Unit]','Description=HkAagent unattended desktop gateway','After=network-online.target display-manager.service','Wants=network-online.target','StartLimitIntervalSec=300','StartLimitBurst=5','','[Service]',...common,'StateDirectory=tars-agent-desktop','StateDirectoryMode=0700','ExecStart='+[electron,path.posix.join(installDirectory,'resources/tars-service/system-desktop.mjs'),'gateway',runtime,'/var/lib/tars-agent-desktop'].map(quoted).join(' '),'ProtectSystem=strict','ProtectHome=read-only','ReadWritePaths=/var/lib/tars-agent-desktop','NoNewPrivileges=true','','[Install]','WantedBy=multi-user.target',''].join('\n');
 const power=['[Unit]','Description=HkAagent independent machine power control','After=network-online.target','Wants=network-online.target','StartLimitIntervalSec=300','StartLimitBurst=5','','[Service]',...common,'StateDirectory=tars-agent-desktop','StateDirectoryMode=0700','ExecStart='+[electron,path.posix.join(installDirectory,'resources/tars-service/power-service.mjs'),runtime,'/var/lib/tars-agent-desktop'].map(quoted).join(' '),'ProtectSystem=strict','ProtectHome=true','ReadWritePaths=/var/lib/tars-agent-desktop','PrivateTmp=true','NoNewPrivileges=true','','[Install]','WantedBy=multi-user.target',''].join('\n');
 return {power:{name:'tars-agent-power.service',scope:'system',content:power},gateway:{name:'tars-agent-desktop-gateway.service',scope:'system',content:gateway},network:{name:'tars-agent-network.service',scope:'system',content:network},workstation:{name:'tars-agent-workstation.service',scope:'user',content:user},
  desktop:{name:'tars-agent.desktop',content:['[Desktop Entry]','Type=Application','Name=HkAagent','Comment=Private network and remote workstation','Exec='+[electron].map(value=>'"'+value.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('%','%%').replaceAll('$','\\$').replaceAll('`','\\`')+'"').join(' '),'Terminal=false','X-GNOME-Autostart-enabled=true',''].join('\n')},
  preserves:['Codex history and credentials','workstation pairing and task receipts'],stage:'acceptance-pending'};
}
