import RFB from '/novnc/core/rfb.js';

// Pinned to noVNC 1.7.0. Keep its complete backing framebuffer and original
// keyboard/pointer mapping, but composite only the visible desktop rectangle.
// This avoids a desktop-sized GPU surface on a phone at actual-pixel zoom.
export default class ViewportRFB extends RFB {
  constructor(...args){
    super(...args);
    // The debug-only hybrid Android shell shares its renderer with WebView.
    // Coalesce actual paints, retaining all damage and a real flush barrier.
    if(/TarsAgentAndroid\//.test(navigator.userAgent))this._cancelCadence=installFrameCadence(this._display);
  }
  disconnect(){this._cancelCadence?.();super.disconnect();}

  _handleRect(){
    const result=super._handleRect();
    if(result&&this._FBU.encoding>=0&&this._FBU.width>0&&this._FBU.height>0)this._paintedPixels=true;
    return result;
  }
  _framebufferUpdate(){
    const complete=super._framebufferUpdate();
    if(complete&&this._paintedPixels){this._paintedPixels=false;this._display.flush().then(()=>{if(this._rfbConnectionState==='connected')this.dispatchEvent(new CustomEvent('framepresented'));});}
    return complete;
  }
  get desktopSize(){return {width:this._display.width,height:this._display.height};}
  setViewport(window){
    if(!['x','y','width','height','scale'].every(k=>Number.isFinite(window[k]))||window.width<=0||window.height<=0||window.scale<=0)throw new Error('Invalid desktop viewport');
    this._visibleWindow={...window};this._applyWindow();
  }
  _updateClip(){if(this._visibleWindow&&this._display.width)return this._applyWindow();return super._updateClip();}
  _updateScale(){if(this._visibleWindow&&this._display.width)return this._applyWindow();return super._updateScale();}
  _applyWindow(){
    const d=this._display,v=this._visibleWindow;if(!v||!d.width||!d.height)return;
    if(!d._viewportLoc||typeof d.viewportChangePos!=='function')throw new Error('noVNC viewport integration requires review');
    const width=Math.min(d.width,Math.ceil(v.width)),height=Math.min(d.height,Math.ceil(v.height));
    const x=Math.max(0,Math.min(d.width-width,Math.floor(v.x))),y=Math.max(0,Math.min(d.height-height,Math.floor(v.y)));
    if(!d.clipViewport)d.clipViewport=true;
    d.viewportChangeSize(width,height);d.scale=v.scale;
    d.viewportChangePos(x-d._viewportLoc.x,y-d._viewportLoc.y);
    Object.assign(this._screen.style,{position:'absolute',left:x*v.scale+'px',top:y*v.scale+'px',width:width*v.scale+'px',height:height*v.scale+'px',overflow:'hidden'});
    this._canvas.style.margin='0';
    Object.assign(this._canvas.dataset,{desktopWidth:d.width,desktopHeight:d.height,viewportX:x,viewportY:y});
    this._setClippingViewport(width<d.width||height<d.height);
  }
}

export function installFrameCadence(display, {interval=100,clock=()=>performance.now(),schedule=setTimeout,cancel=clearTimeout}={}){
  const flip=display.flip.bind(display),flush=display.flush.bind(display);
  let last=-Infinity,timer=null,waiting=null,resolvePaint=null,disposed=false;
  const paint=()=>{
    timer=null;
    if(!disposed){last=clock();flip();}
    const resolve=resolvePaint;waiting=null;resolvePaint=null;resolve?.();
  };
  display.flip=function(fromQueue){
    if(disposed)return;
    if(this._renderQ.length&&!fromQueue)return flip(fromQueue);
    const remaining=interval-(clock()-last);
    if(remaining<=0&&timer===null){last=clock();return flip(fromQueue);}
    if(timer===null){waiting=new Promise(resolve=>{resolvePaint=resolve;});timer=schedule(paint,Math.max(1,remaining));}
  };
  display.flush=async()=>{await flush();while(waiting)await waiting;};
  return ()=>{disposed=true;if(timer!==null)cancel(timer);timer=null;resolvePaint?.();waiting=null;resolvePaint=null;};
}
