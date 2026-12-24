import path from 'node:path';
const quoted=value=>'"'+value.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('%','%%')+'"';
function absolute(value){if(typeof value!=='string'||!path.posix.isAbsolute(value)||/[\r\n\0]/.test(value))throw new Error('Absolute single-line service path required');return value}
/** Installation preview only. Writing system service files is owned by the installer. */
export function linuxServicePlan({installDirectory,userStateDirectory,userId,display=':0',xauthority}){
 absolute(installDirectory);absolute(userStateDirectory);absolute(xauthority);
 if(!Number.isInteger(userId)||userId<1||!/^:\d+$/.test(display))throw new Error('Invalid workstation session identity');
 const electron=path.posix.join(installDirectory,'tars-agent-desktop');
 const entry=path.posix.join(installDirectory,'resources/tars-service/desktop-service.mjs');
 const runtime=path.posix.join(installDirectory,'resources/tars-runtime');
 const common=['Type=simple','Environment=ELECTRON_RUN_AS_NODE=1','Restart=on-failure','RestartSec=3','TimeoutStopSec=15','UMask=0077'];
 const network=['[Unit]','Description=Tars Agent private network','After=network-online.target','Wants=network-online.target','StartLimitIntervalSec=300','StartLimitBurst=5','','[Service]',...common,
  'StateDirectory=tars-agent-network','StateDirectoryMode=0700','RuntimeDirectory=tars-agent-network','RuntimeDirectoryMode=0755',
  'ExecStart='+[electron,entry,'network',runtime,'/var/lib/tars-agent-network','/run/tars-agent-network/core.sock',String(userId)].map(quoted).join(' '),
  'ProtectHome=read-only','ProtectSystem=strict','ReadWritePaths=/var/lib/tars-agent-network /run/tars-agent-network','PrivateTmp=true','NoNewPrivileges=true',
  'CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW','AmbientCapabilities=CAP_NET_ADMIN CAP_NET_RAW','','[Install]','WantedBy=multi-user.target',''].join('\n');
 const user=['[Unit]','Description=Tars Agent workstation user session','After=graphical-session.target','PartOf=graphical-session.target','StartLimitIntervalSec=300','StartLimitBurst=5','','[Service]',...common,
  'Environment='+quoted('DISPLAY='+display),'Environment='+quoted('XAUTHORITY='+xauthority),
  'ExecStart='+[electron,entry,'workstation',runtime,userStateDirectory].map(quoted).join(' '),
  'NoNewPrivileges=true','','[Install]','WantedBy=graphical-session.target',''].join('\n');
 return {network:{name:'tars-agent-network.service',scope:'system',content:network},workstation:{name:'tars-agent-workstation.service',scope:'user',content:user},
  preserves:['Codex history and credentials','workstation pairing and task receipts'],stage:'acceptance-pending'};
}
