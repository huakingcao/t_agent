import fs from 'node:fs/promises';
import path from 'node:path';
import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),[mode,source]=process.argv.slice(2);
const exists=async p=>{try{await fs.access(p);return true;}catch{return false;}};
const destination=path.join(config.state,'portable-profile');
async function copyTree(from,to){
 const stat=await fs.lstat(from);if(stat.isSymbolicLink())throw new Error('Profile export/import does not follow symlinks: '+from);
 if(stat.isDirectory()){await fs.mkdir(to,{recursive:true,mode:0o700});for(const name of await fs.readdir(from)){if(name.startsWith('.')||['node_modules','__pycache__'].includes(name))continue;await copyTree(path.join(from,name),path.join(to,name));}}
 else if(stat.isFile()){await fs.copyFile(from,to,fs.constants.COPYFILE_EXCL);await fs.chmod(to,0o600);}
}
if(mode==='export'){
 if(await exists(destination))throw new Error('Export already exists; preserve or rename it before making another export.');
 await fs.mkdir(destination,{recursive:true,mode:0o700});
 const skills=path.join(config.codexHome,'skills');if(await exists(skills))await copyTree(skills,path.join(destination,'skills'));
 for(const name of ['AGENTS.md'])if(await exists(path.join(config.codexHome,name)))await copyTree(path.join(config.codexHome,name),path.join(destination,name));
 if(await exists(path.join(config.codexHome,'config.toml'))){
  const lines=(await fs.readFile(path.join(config.codexHome,'config.toml'),'utf8')).split('\n');let section='',out=[];
  for(const line of lines){if(/^\s*\[/.test(line)){section=line.trim();if(/^\[model_providers\.[\w-]+\]$/.test(section))out.push('\n'+section);continue;}
   const match=line.match(/^\s*([\w-]+)\s*=/);if(!match)continue;
   const allowed=section===''?['model','model_provider','model_reasoning_effort','approval_policy','sandbox_mode']: /^\[model_providers\.[\w-]+\]$/.test(section)?['name','wire_api','env_key','requires_openai_auth']:[];
   if(allowed.includes(match[1]))out.push(line);
   if(match[1]==='base_url'&&/^\[model_providers\.[\w-]+\]$/.test(section)){const raw=line.match(/=\s*"([^"]+)"/);if(raw){const url=new URL(raw[1]);if(!url.username&&!url.password&&!url.search)out.push(line);}}
  }
  await fs.writeFile(path.join(destination,'codex-config.template.toml'),out.join('\n')+'\n',{mode:0o600});
 }
 await fs.writeFile(path.join(destination,'PRIVATE-TRANSFER.txt'),'Contains private personal skills and AGENTS instructions. Transfer privately; never commit or upload this directory. No auth.json, API key, SSH key, browser login, chat database or Android signing key is exported.\n',{mode:0o600});
 console.log('Private profile exported: '+destination);
}else if(mode==='import'&&source){
 const from=await fs.realpath(source);await fs.mkdir(config.codexHome,{recursive:true,mode:0o700});
 if(await exists(path.join(from,'skills'))){const target=path.join(config.codexHome,'skills');await fs.mkdir(target,{recursive:true});for(const name of await fs.readdir(path.join(from,'skills'))){if(name.startsWith('.'))continue;if(await exists(path.join(target,name)))throw new Error('Skill exists, import will not overwrite: '+name);await copyTree(path.join(from,'skills',name),path.join(target,name));}}
 if(await exists(path.join(from,'AGENTS.md'))){if(await exists(path.join(config.codexHome,'AGENTS.md')))console.log('Existing AGENTS.md preserved; merge the exported file manually.');else await copyTree(path.join(from,'AGENTS.md'),path.join(config.codexHome,'AGENTS.md'));}
 console.log('Skills imported. Merge codex-config.template.toml manually; authenticate each provider/connector on this computer.');
}else throw new Error('Usage: node scripts/portable-profile.mjs export | import /private/profile/path');
