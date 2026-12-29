import {test} from 'node:test';
import assert from 'node:assert/strict';
import {linuxServicePlan} from '../src/linux-service-plan.mjs';
test('Linux service plan separates private privileged VPN from user capture and quotes install paths',()=>{
 const input={installDirectory:'/opt/Tars Agent%v',userStateDirectory:'/home/user/.local/share/Tars Agent',userId:1000,display:':98',xauthority:'/home/user/.Xauthority'};
 const plan=linuxServicePlan(input);
 assert.match(plan.network.content,/StateDirectoryMode=0700/);assert.match(plan.network.content,/RuntimeDirectoryMode=0755/);
 assert.match(plan.network.content,/CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW/);assert.match(plan.network.content,/Tars Agent%%v/);
 assert.match(plan.workstation.content,/PartOf=graphical-session.target/);assert.match(plan.workstation.content,/PassEnvironment=DISPLAY XAUTHORITY/);assert.doesNotMatch(plan.workstation.content,/Environment="DISPLAY=/);
 assert.doesNotMatch(plan.workstation.content,/User=root|CAP_NET_ADMIN/);assert.doesNotMatch(plan.network.content,/DISPLAY=|XAUTHORITY=/);
 assert.match(plan.gateway.content,/WantedBy=multi-user.target/);assert.match(plan.gateway.content,/StateDirectoryMode=0700/);assert.match(plan.gateway.content,/system-desktop.mjs/);assert.doesNotMatch(plan.gateway.content,/ELECTRON_RUN_AS_NODE=0|User=1000/);
 assert.match(plan.power.content,/power-service.mjs/);assert.match(plan.power.content,/WantedBy=multi-user.target/);assert.doesNotMatch(plan.power.content,/Requires=|PartOf=|DISPLAY|system-desktop.mjs/);
 assert.match(plan.desktop.content,/X-GNOME-Autostart-enabled=true/);assert.match(plan.desktop.content,/Tars Agent%%v/);
 assert.throws(()=>linuxServicePlan({...input,userId:0}),/identity/);assert.throws(()=>linuxServicePlan({...input,display:':1\nExecStart=bad'}),/identity/);
 assert.throws(()=>linuxServicePlan({...input,installDirectory:'/opt/test\nExecStart=bad'}),/single-line/);
});
