// DrawerSheet geometry follows the user-supplied TarsLink reference.
// The clones are visual only: inert, without IDs or event handlers.
const flights=new Map();
export function genieGeometry(width,height,anchor,u,p){const near=anchor.x<width/2?1-u:u,q=Math.pow(p,.7+2.2*near*near);return {sx:p+12/width*(1-p),sy:q+12/height*(1-q),dx:(anchor.x-6)*(1-p),dy:(anchor.y-6)*(1-q)};}
export function genie(element,anchorElement,opening=true){
  flights.get(element)?.cancel();
  if(matchMedia('(prefers-reduced-motion:reduce)').matches)return Promise.resolve();
  const rect=element.getBoundingClientRect(),ar=anchorElement?.getBoundingClientRect();
  if(!rect.width||!rect.height)return Promise.resolve();
  const anchor={x:(ar?ar.left+ar.width/2:innerWidth/2)-rect.left,y:(ar?ar.top+ar.height/2:innerHeight)-rect.top};
  const root=document.createElement('div');root.className='genie-sheet';root.inert=true;root.setAttribute('aria-hidden','true');root.dataset.columns='28';
  Object.assign(root.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
  const source=element.cloneNode(true);source.classList.add('genie-content');source.removeAttribute('id');source.removeAttribute('aria-modal');
  source.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id'));
  const originals=element.querySelectorAll('input,textarea,select');source.querySelectorAll('input,textarea,select').forEach((e,i)=>{e.value=originals[i]?.value||'';e.removeAttribute('name');});
  Object.assign(source.style,{width:rect.width+'px',height:rect.height+'px',maxHeight:'none',position:'absolute',visibility:'visible',overflow:'hidden'});
  const strips=[];for(let i=0;i<28;i++){const strip=document.createElement('div');strip.className='genie-strip';Object.assign(strip.style,{left:0,width:(rect.width/28+.7)+'px',height:rect.height+'px'});const clone=source.cloneNode(true);clone.style.left=(-i*rect.width/28)+'px';strip.append(clone);root.append(strip);strips.push(strip);}
  document.body.append(root);const visibility=element.style.visibility;element.style.visibility='hidden';
  let raf=0,done=false,resolve;const promise=new Promise(r=>resolve=r);
  const finish=()=>{if(done)return;done=true;cancelAnimationFrame(raf);root.remove();element.style.visibility=visibility;flights.delete(element);resolve();};
  flights.set(element,{cancel:finish});const start=performance.now(),duration=opening?250:360;
  function paint(now){const t=Math.min(1,Math.max(0,(now-start)/duration)),smooth=t*t*(3-2*t),p=opening?smooth:1-smooth;root.style.opacity=Math.min(1,p*5);root.dataset.progress=p.toFixed(4);
    strips.forEach((strip,i)=>{const x=i*rect.width/28,cw=rect.width/28+.7,a=genieGeometry(rect.width,rect.height,anchor,x/rect.width,p),b=genieGeometry(rect.width,rect.height,anchor,(x+cw)/rect.width,p),x0=a.dx+x*a.sx,x1=b.dx+(x+cw)*b.sx,D=a.sy/b.sy,c=(D-1)/cw,A=(x1*D-x0)/cw,B=(b.dy*D-a.dy)/cw;strip.style.transform=`matrix3d(${A},${B},0,${c},0,${a.sy},0,0,0,0,1,0,${x0},${a.dy},0,1)`;});
    if(t<1)raf=requestAnimationFrame(paint);else finish();
  }raf=requestAnimationFrame(paint);return promise;
}
