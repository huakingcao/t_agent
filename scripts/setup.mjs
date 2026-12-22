import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {ROOT,loadConfig} from '../src/config.mjs';
import {platformDefaults} from '../src/platform.mjs';
const args=process.argv.slice(2),options={};
for(let i=0;i<args.length;i+=2){if(!['--context','--root','--codex','--pipe'].includes(args[i])||!args[i+1])throw new Error('Usage: node scripts/setup.mjs --context THREAD_ID [--root PATH] [--codex EXE] [--pipe PIPE]');options[args[i]]=args[i+1];}
if(options['--context']&&!/^[\w-]{8,100}$/.test(options['--context']))throw new Error('Invalid desktop thread ID');
let saved={};try{saved=JSON.parse(await fs.readFile(path.join(ROOT,'config.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
const config={...platformDefaults(),...saved};
config.roots=config.roots?.length?config.roots:[ROOT];
if(options['--root'])config.roots=[await fs.realpath(options['--root'])];
if(options['--context'])config.codexAppContextThreadId=options['--context'];
if(options['--pipe'])config.codexAppSocket=options['--pipe'];
if(options['--codex'])config.codexExecutable=await fs.realpath(options['--codex']);
if(process.platform==='win32'&&!config.codexExecutable){
 const npm=path.join(path.dirname(process.execPath),'npm.cmd');
 // Invoke the fixed npm command through cmd; no user content is inserted into shell code.
 const npmRoot=execFileSync(process.env.ComSpec||'cmd.exe',['/d','/s','/c','npm root -g'],{encoding:'utf8'}).trim();
 const candidates=[path.join(npmRoot,'@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','codex','codex.exe'),path.join(npmRoot,'@openai','codex','vendor','x86_64-pc-windows-msvc','codex','codex.exe')];
 for(const file of candidates){try{await fs.access(file);config.codexExecutable=file;break;}catch{}}
 if(!config.codexExecutable)console.log('Codex native executable not found; pass --codex with the desktop/native codex.exe path.');
}
for(const root of config.roots){if(!(await fs.stat(root)).isDirectory())throw new Error('Workspace root is not a directory');}
await fs.writeFile(path.join(ROOT,'config.json'),JSON.stringify(config,null,2)+'\n',{mode:0o600});
await loadConfig(); // Generate a fresh access token; never reuse another workstation's identity.
console.log('Local config ready: '+path.join(ROOT,'config.json'));
console.log('Private pairing token: '+path.join(ROOT,'.state','access-token'));
if(!config.codexAppContextThreadId)console.log('Next: open a setup chat in this computer’s Codex desktop and rerun with --context THREAD_ID.');
console.log('Run npm start, then tailscale serve --bg http://127.0.0.1:3088; put the new HTTPS address into Android connection settings.');
