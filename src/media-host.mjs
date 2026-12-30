import {randomBytes} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import net from 'node:net';
import {spawn} from 'node:child_process';

const SIGNAL_LIMIT = 256 * 1024;

/** Loopback worker; the public gateway owns authentication and desktop leases. */
export class MediaHost {
  constructor(config, {spawnProcess = spawn, fetchResponse = fetch} = {}) {
    Object.assign(this, {config, spawnProcess, fetchResponse});
    this.process = null;
    this.ready = null;
    this.closed = false;
    this.secret = randomBytes(32).toString('hex');
    this.peers = new Map();
    this.epochs = new Map();
    this.outputProcess = null;
    this.outputReady = null;
    this.outputRetry = null;
  }

  prepareOutput() {
    if (process.platform !== 'linux' || this.closed || !this.config.mediaPython || this.config.mediaAudioEnabled === false) return Promise.resolve();
    if (this.outputReady) return this.outputReady;
    const pending = (async () => {
      if (!path.isAbsolute(this.config.mediaPython)) throw new Error('Invalid audio runtime');
      await fs.access(this.config.mediaPython);
      if (this.closed) return;
      const child = this.spawnProcess(this.config.mediaPython,
        [path.join(this.config.mediaDirectory || path.join(this.config.root || process.cwd(), 'media'), 'system_audio.py'), '--prepare-output'],
        {env: {...process.env}, stdio: 'ignore', windowsHide: true});
      this.outputProcess = child;
      let ended = false;
      const restart = () => {
        if (ended) return;
        ended = true;
        if (this.outputProcess === child) this.outputProcess = null;
        this.outputReady = null;
        if (!this.closed) {
          this.outputRetry = setTimeout(() => { this.outputRetry = null; this.prepareOutput().catch(() => {}); }, 5000);
          this.outputRetry.unref();
        }
      };
      child.once('error', restart); child.once('exit', restart);
    })();
    this.outputReady = pending;
    pending.catch(() => { if (this.outputReady === pending) this.outputReady = null; });
    return pending;
  }

  async start() {
    if (this.closed) throw new Error('媒体服务已关闭');
    if (!this.ready) {
      const pending = this.boot();
      this.ready = pending;
      pending.catch(() => { if (this.ready === pending) this.ready = null; });
    }
    return this.ready;
  }

  async boot() {
    if (!this.config.mediaPython || !path.isAbsolute(this.config.mediaPython) || !this.config.desktopDisplay)
      throw new Error('工作机原生媒体未配置');
    await fs.access(this.config.mediaPython);
    this.port = await new Promise((resolve, reject) => {
      const server = net.createServer();
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        server.close(error => error ? reject(error) : resolve(port));
      });
    });
    // close() can run while the filesystem or port allocation is pending.
    if (this.closed) throw new Error('媒体服务已关闭');
    const environment = {...process.env, DISPLAY: this.config.desktopDisplay,
      TARS_MEDIA_TOKEN: this.secret, TARS_MEDIA_PORT: String(this.port),
      TARS_MEDIA_TEST_ISOLATED: this.config.mediaTestIsolated === true ? 'true' : 'false',
      ...(this.config.mediaPrivateIp ? {TARS_MEDIA_PRIVATE_IP: this.config.mediaPrivateIp} : {})};
    const child = this.spawnProcess(this.config.mediaPython,
      [path.join(this.config.mediaDirectory || path.join(this.config.root || process.cwd(), 'media'), 'host.py')],
      {env: environment, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
    this.process = child;
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', () => {});
    let failure = false;
    child.once('error', () => { failure = true; });
    child.once('exit', () => {
      failure = true;
      if (this.process === child) {
        this.process = null;
        this.ready = null;
        this.peers.clear();
      }
    });
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && !failure && !this.closed) {
      try {
        const status = await this.request('/health', undefined, 1000);
        if (status.ok && !failure && !this.closed) return;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    await this.stopChild(child);
    throw new Error('原生媒体服务启动失败，可切换兼容画面');
  }

  async request(route, body, timeout = 25000) {
    const response = await this.fetchResponse(`http://127.0.0.1:${this.port}${route}`, {
      method: body ? 'POST' : 'GET',
      headers: {'content-type': 'application/json', authorization: 'Bearer ' + this.secret},
      ...(body ? {body: JSON.stringify(body)} : {}), signal: AbortSignal.timeout(timeout)});
    const reader = response.body?.getReader();
    if (!reader) throw new Error('媒体信令为空');
    const chunks = []; let size = 0;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > SIGNAL_LIMIT) throw new Error('媒体信令超过限制');
        chunks.push(Buffer.from(value));
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    if (!response.ok) throw new Error('媒体信令失败（' + response.status + '）');
    try { return JSON.parse(Buffer.concat(chunks, size).toString()); }
    catch { throw new Error('媒体信令格式错误'); }
  }

  async offer(lease, body, isCurrent) {
    if (!body || body.type !== 'offer' || typeof body.sdp !== 'string' || !body.sdp.length || body.sdp.length > 200000 ||
        (body.audio!==undefined&&typeof body.audio!=='boolean') || (body.audioEnabled!==undefined&&typeof body.audioEnabled!=='boolean') || (body.quality!==undefined&&(!Number.isInteger(body.quality)||body.quality<0||body.quality>3)) || !Array.isArray(body.candidates) || body.candidates.length > 32 || body.candidates.some(c =>
          !c || typeof c.candidate !== 'string' || c.candidate.length > 2048 ||
          typeof c.sdpMid !== 'string' || c.sdpMid.length > 64 || !Number.isInteger(c.sdpMLineIndex) || c.sdpMLineIndex < 0 || c.sdpMLineIndex > 16))
      throw new Error('视频协商参数无效');
    if (!isCurrent() || this.closed) throw new Error('桌面租约已失效');
    const epoch=(this.epochs.get(lease)||0)+1;
    this.epochs.set(lease,epoch);
    const valid=()=>isCurrent()&&this.epochs.get(lease)===epoch&&!this.closed;
    await Promise.all([...this.peers].filter(([,key])=>key===lease).map(([id])=>this.closePeer(id,lease)));
    await this.start();
    if (!valid() || this.closed) throw new Error('桌面租约已失效');
    const result = await this.request('/offer', {...body, lease});
    if (!valid()) {
      await this.request('/close', {peerId: result.peerId}).catch(() => {});
      throw new Error('桌面租约已失效');
    }
    if (typeof result.peerId !== 'string' || !/^[\w-]{1,80}$/.test(result.peerId) ||
        result.type !== 'answer' || typeof result.sdp !== 'string' || result.sdp.length > 200000)
      throw new Error('媒体服务返回了无效的协商结果');
    this.peers.set(result.peerId, lease);
    return result;
  }

  async quality(peerId, lease, quality, sequence, paused=false) {
    if (!Number.isInteger(quality)||quality<0||quality>3||!Number.isInteger(sequence)||sequence<1||sequence>2147483647||typeof paused!=='boolean')
      throw new Error('画质设置参数无效');
    if (this.closed||this.peers.get(peerId)!==lease)throw new Error('画质连接已失效');
    return this.request('/quality', {peerId, quality, sequence, paused});
  }

  async audio(peerId, lease, enabled, sequence) {
    if (typeof enabled !== 'boolean' || !Number.isInteger(sequence) || sequence < 1 || sequence > 2147483647)
      throw new Error('声音开关参数无效');
    if (this.closed || this.peers.get(peerId) !== lease) throw new Error('声音连接已失效');
    return this.request('/audio', {peerId, enabled, sequence});
  }

  async closePeer(peerId, lease) {
    if (this.peers.get(peerId) !== lease) return {ok: true};
    this.peers.delete(peerId);
    await this.request('/close', {peerId}).catch(() => {});
    return {ok: true};
  }

  async statistics(lease) {
    if (this.closed || ![...this.peers.values()].includes(lease)) return {streams: []};
    const response = await this.request('/health', undefined, 3000);
    return {streams: (Array.isArray(response.streams) ? response.streams : [])
      .filter(row => this.peers.get(row.peerId) === lease)
      .map(({peerId, ...value}) => value)};
  }

  revoke(lease) {
    this.epochs.delete(lease);
    for (const [peerId, key] of this.peers) if (key === lease) this.closePeer(peerId, lease).catch(() => {});
  }

  async stopChild(child) {
    if (child.exitCode !== null || child.signalCode != null) return;
    const exit = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    let timer;
    await Promise.race([exit, new Promise(resolve => {timer = setTimeout(resolve, 2000);})]);
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode == null) child.kill('SIGKILL');
  }

  async close() {
    this.closed = true;
    clearTimeout(this.outputRetry); this.outputRetry = null;
    const output = this.outputProcess; this.outputProcess = null;
    if (output) await this.stopChild(output);
    this.peers.clear();this.epochs.clear();
    const child = this.process;
    this.process = null;
    if (child) await this.stopChild(child);
    // boot() checks closed before spawning and after probing health.
  }
}
