/** Preserve every existing login setting; force only the greeter's capture-compatible Xorg mode. */
export function enableGdmXorg(text){
 if(typeof text!=='string'||Buffer.byteLength(text)>256*1024||text.includes('\0'))throw new Error('Invalid GDM configuration');
 const lines=text.split('\n');let section='',found=false;
 for(let i=0;i<lines.length;i++){
  const heading=lines[i].match(/^\s*\[([^\]]+)\]\s*$/);if(heading){section=heading[1];continue}
  if(section==='daemon'&&/^\s*WaylandEnable\s*=/.test(lines[i])){
   if(!/^\s*WaylandEnable\s*=\s*false\s*$/.test(lines[i]))lines[i]='WaylandEnable=false';
   found=true
  }
 }
 if(!found){const index=lines.findIndex(line=>/^\s*\[daemon\]\s*$/.test(line));if(index>=0)lines.splice(index+1,0,'WaylandEnable=false');else lines.push('[daemon]','WaylandEnable=false','')}
 return lines.join('\n');
}

export function assertGdmXorgUpdate(text,hasBackup){
 const applied=enableGdmXorg(text);
 if(applied!==text&&hasBackup)throw new Error('Existing GDM backup differs; refusing to replace it');
 return applied;
}
