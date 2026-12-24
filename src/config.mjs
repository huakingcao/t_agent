import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import {platformDefaults} from './platform.mjs';
import {writeDurable} from './durable-state.mjs';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const APP_VERSION = '0.3.0';
export async function loadConfig() {
  // The desktop companion owns a separate installation state. Existing CLI deployments
  // retain their original location when no explicit runtime path is supplied.
  const state = process.env.TARS_AGENT_STATE_DIR || path.join(ROOT, '.state');
  if (!path.isAbsolute(state)) throw new Error('运行状态目录必须为绝对路径');
  await fs.mkdir(state, { recursive: true, mode: 0o700 });
  let saved = {};
  const configFile=process.env.TARS_AGENT_CONFIG_FILE || path.join(ROOT, 'config.json');
  if (!path.isAbsolute(configFile)) throw new Error('配置文件必须为绝对路径');
  try { saved = JSON.parse(await fs.readFile(configFile, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const downloads=path.join(os.homedir(),process.platform==='linux'?'下载':'Downloads');
  const hasDownloads=await fs.stat(downloads).then(s=>s.isDirectory()).catch(()=>false);
  const config = {
    host: '127.0.0.1', port: 3088,
    roots: [path.dirname(ROOT),...hasDownloads?[downloads]:[]],
    codexHome: process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
    happyHome: path.join(state, 'happy'),
    happyWebUrl: 'https://app.happy.engineering',
    browserCdpUrl: null,
    ...platformDefaults(),
    ...saved, state,
  };
  for (const field of ['port']) if (!Number.isInteger(config[field]) || config[field] < 1 || config[field] > 65535) throw new Error('无效端口');
  const tokenFile = path.join(state, 'access-token');
  try { config.token = (await fs.readFile(tokenFile, 'utf8')).trim(); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    config.token = randomBytes(32).toString('hex');
    await writeDurable(tokenFile, config.token, {exclusive:true});
  }
  if (!/^[a-f0-9]{64}$/.test(config.token)) throw new Error('访问密钥格式无效');
  return config;
}
