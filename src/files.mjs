import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {pathToFileURL} from 'node:url';
const run = promisify(execFile);
const blocked = /(^|\/)(\.ssh|\.codex|\.happy|\.state|\.git|node_modules)(\/|$)|(^|\/)(\.env(?:\..*)?|auth\.json|credentials[^/]*|access-token|.*\.(?:pem|key))$/i;
const isPrivate=p=>blocked.test(p.replaceAll('\\','/'));
export class Files {
  constructor(config) { this.config = config; }
  async resolve(input, directory = false) {
    if (typeof input !== 'string' || !path.isAbsolute(input) || input.includes('\0')) throw new Error('必须指定绝对路径');
    let candidate;
    try{candidate=await fs.realpath(input);}catch(e){if(e.code==='ENOENT')throw new Error('工作目录不存在，请选择已有目录或创建目录后重试');throw e;}
    if (isPrivate(candidate)) throw new Error('该路径包含私有配置，不提供远程预览');
    const roots = await Promise.all(this.config.roots.map(p => fs.realpath(p)));
    if (!roots.some(root => candidate === root || candidate.startsWith(root + path.sep))) throw new Error('路径超出已配置工作目录');
    const stat = await fs.stat(candidate);
    if (directory ? !stat.isDirectory() : !stat.isFile()) throw new Error(directory ? '不是目录' : '不是文件');
    return { path: candidate, stat };
  }
  async createDirectory(input) {
    if(typeof input!=='string'||!path.isAbsolute(input)||input.includes('\0'))throw new Error('必须指定绝对路径');
    // Create one explicitly requested folder under an existing, authorized parent.
    const normalized=path.normalize(input),name=path.basename(normalized);
    if(isPrivate(normalized))throw new Error('该路径包含私有配置');
    const parent=await this.resolve(path.dirname(normalized),true);
    const target=path.join(parent.path,name);
    try{await fs.mkdir(target,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
    return {path:(await this.resolve(target,true)).path,created:true};
  }
  async list(input) {
    const item = await this.resolve(input, true);
    const entries = await fs.readdir(item.path, { withFileTypes: true });
    const output = [];
    for (const entry of entries.slice(0, 500)) {
      const p = path.join(item.path, entry.name);
      try {
        const candidate = await fs.realpath(p);
        if (isPrivate(candidate)) continue;
        const roots = await Promise.all(this.config.roots.map(root => fs.realpath(root)));
        if (!roots.some(root => candidate === root || candidate.startsWith(root + path.sep))) continue;
        const stat = await fs.stat(candidate);
        output.push({ name: entry.name, path: p, directory: stat.isDirectory(), size: stat.size });
      } catch { /* Broken links are omitted. */ }
    }
    return output.sort((a,b) => Number(b.directory)-Number(a.directory) || a.name.localeCompare(b.name));
  }
  async preview(input) {
    const item = await this.resolve(input);
    if (item.stat.size > 32 * 1024 * 1024) throw new Error('预览限制为 32 MB，请在电脑端打开');
    const ext = path.extname(item.path).toLowerCase();
    const images = { '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif' };
    if (images[ext]) return { kind:'image', mime:images[ext], data:await fs.readFile(item.path), name:path.basename(item.path) };
    if (ext === '.pdf') return { kind:'pdf', mime:'application/pdf', data:await fs.readFile(item.path), name:path.basename(item.path) };
    if (['.docx','.pptx','.xlsx','.odt','.odp'].includes(ext)) {
      const hash = createHash('sha256').update(item.path + item.stat.mtimeMs + item.stat.size).digest('hex');
      const output = path.join(this.config.state, 'previews', hash);
      await fs.mkdir(output, { recursive:true, mode:0o700 });
      const target = path.join(output, path.basename(item.path, ext) + '.pdf');
      try { await fs.access(target); }
      catch {
        const profile = path.join(output, 'profile');
        await fs.mkdir(path.join(profile,'user'),{recursive:true,mode:0o700});
        await fs.writeFile(path.join(profile,'user','registrymodifications.xcu'),`<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>`);
        await run(this.config.officeExecutable||'libreoffice', ['-env:UserInstallation=' + pathToFileURL(profile).href,'--headless','--convert-to','pdf','--outdir',output,item.path], { timeout:60000, maxBuffer:1024*1024 });
      }
      return { kind:'pdf', mime:'application/pdf', data:await fs.readFile(target), name:path.basename(target) };
    }
    if (item.stat.size > 1024 * 1024) throw new Error('文本预览限制为 1 MB');
    const data = await fs.readFile(item.path);
    if (data.includes(0)) throw new Error('此二进制格式暂不支持预览');
    return { kind:'text', mime:'text/plain; charset=utf-8', data, name:path.basename(item.path) };
  }
}
