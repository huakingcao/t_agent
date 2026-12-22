import { chromium } from 'playwright';
import path from 'node:path';
export class BrowserTools {
  constructor(config) { this.config = config; this.context = null; this.browser = null; }
  async getContext() {
    if (this.context) return this.context;
    if (this.config.browserCdpUrl) {
      const url = new URL(this.config.browserCdpUrl);
      if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)) throw new Error('浏览器调试接口必须在本机');
      this.browser = await chromium.connectOverCDP(url.href);
      this.context = this.browser.contexts()[0];
      if (!this.context) throw new Error('浏览器未提供上下文');
    } else {
      this.context = await chromium.launchPersistentContext(path.join(this.config.state,'browser-profile'), {
        ...(this.config.browserExecutable?{executablePath:this.config.browserExecutable}:{channel:'chrome'}), headless: !this.config.desktopDisplay,
        env: { ...process.env, ...(process.platform!=='win32'&&this.config.desktopDisplay ? { DISPLAY:this.config.desktopDisplay,XAUTHORITY:this.config.desktopXauthority } : {}) },
        viewport:{width:1280,height:800}, acceptDownloads:true,
      });
    }
    return this.context;
  }
  async page(tab) {
    const context = await this.getContext();
    const pages = context.pages();
    if (!Number.isInteger(tab) || tab < 0 || tab >= pages.length) throw new Error('标签页不存在，请先列出标签页');
    return pages[tab];
  }
  async call(action, args) {
    if (action === 'tabs') {
      const context = await this.getContext();
      return Promise.all(context.pages().map(async (p,id) => ({id,url:p.url(),title:await p.title()})));
    }
    if (action === 'open') {
      const url = new URL(args.url);
      if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('仅允许无内嵌凭据的 HTTP/HTTPS 地址');
      const context = await this.getContext(); const page = await context.newPage();
      await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:30000});
      return {tab:context.pages().indexOf(page),url:page.url(),title:await page.title()};
    }
    const page = await this.page(args.tab);
    if (action === 'read') return {url:page.url(),title:await page.title(),snapshot:(await page.locator('body').ariaSnapshot({timeout:10000})).slice(0,60000)};
    if (action === 'screenshot') return { image:await page.screenshot({type:'png'}),mime:'image/png' };
    if (action === 'click' || action === 'fill') {
      const locator = args.role ? page.getByRole(args.role,{name:args.name,exact:true}) : page.getByLabel(args.label,{exact:true});
      if (await locator.count() !== 1) throw new Error('目标必须唯一，请读取页面并使用准确角色、名称或标签');
      if (action === 'click') await locator.click({timeout:10000});
      else await locator.fill(args.value,{timeout:10000});
      return {url:page.url(),text:(await page.locator('body').innerText()).slice(0,40000)};
    }
    throw new Error('未知浏览器操作');
  }
  async close() {
    // CDP belongs to the user; disconnect without closing their browser.
    if (this.config.browserCdpUrl) await this.browser?.close();
    else await this.context?.close();
    this.context=null;
  }
}
