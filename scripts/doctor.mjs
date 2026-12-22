import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { loadConfig } from '../src/config.mjs';
import { Files } from '../src/files.mjs';
import { History } from '../src/history.mjs';
import { HappyBridge } from '../src/happy.mjs';
import { DesktopTools } from '../src/desktop.mjs';
import {CodexApp} from '../src/codex-app.mjs';
const run=promisify(execFile),config=await loadConfig();
const results={};
for(const command of ['codex','node','python3','google-chrome','libreoffice','xdotool','wmctrl','xclip','x11vnc']) {
  try { const {stdout}=await run('which',[command]);results[command]=stdout.trim(); }
  catch { results[command]=null; }
}
const history=await new History(config).read();results.history={count:history.length,archived:history.filter(x=>x.archived).length};
results.skills={};for(const name of ['feishu-chat-to-code','feishu-personal-documents','tars-small-package','tars-device-nodes']) {
  try{await fs.access(path.join(config.codexHome,'skills',name,'SKILL.md'));results.skills[name]=true;}catch{results.skills[name]=false;}
}
results.happy=await new HappyBridge(config,new Files(config)).status();
results.desktop=await new DesktopTools(config).status();
results.codexApp=await new CodexApp(config,{}).status();
console.log(JSON.stringify(results,null,2));
