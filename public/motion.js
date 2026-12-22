// A single composited layer preserves the reference's pop motion without DOM clones.
const flights=new Map();
export function genie(element,anchorElement,opening=true){
  flights.get(element)?.cancel();
  if(matchMedia('(prefers-reduced-motion:reduce)').matches)return Promise.resolve();
  const rect=element.getBoundingClientRect(),anchor=anchorElement?.getBoundingClientRect();
  if(!rect.width||!rect.height)return Promise.resolve();
  const previousOrigin=element.style.transformOrigin,previousChange=element.style.willChange;
  element.style.transformOrigin=anchor?`${Math.max(0,Math.min(rect.width,anchor.left+anchor.width/2-rect.left))}px ${Math.max(0,Math.min(rect.height,anchor.top+anchor.height/2-rect.top))}px`:'50% 100%';
  element.style.willChange='transform, opacity';
  const collapsed={transform:'translateY(36px) scale(.92)',opacity:0},expanded={transform:'translateY(0) scale(1)',opacity:1};
  const animation=element.animate(opening?[collapsed,expanded]:[expanded,collapsed],{duration:opening?260:200,easing:opening?'cubic-bezier(.16,1,.3,1)':'cubic-bezier(.4,0,1,1)',fill:'both'});
  let done=false;
  const cleanup=()=>{if(done)return;done=true;animation.cancel();element.style.transformOrigin=previousOrigin;element.style.willChange=previousChange;if(flights.get(element)?.animation===animation)flights.delete(element);};
  flights.set(element,{animation,cancel:cleanup});
  return animation.finished.catch(()=>{}).finally(cleanup);
}
