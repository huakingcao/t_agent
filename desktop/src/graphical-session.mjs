import path from 'node:path';

/** Read only the current user's graphical session; never guess another user's display. */
export function graphicalSession(environment, home, managerEnvironment='') {
 const values={};
 for(const line of managerEnvironment.split('\n')){
  const index=line.indexOf('=');if(index>0&&['DISPLAY','XAUTHORITY'].includes(line.slice(0,index)))values[line.slice(0,index)]=line.slice(index+1);
 }
 const display=environment.DISPLAY||values.DISPLAY;
 const authority=environment.XAUTHORITY||values.XAUTHORITY||path.join(home,'.Xauthority');
 if(!/^:\d+(?:\.\d+)?$/.test(display||'')||!path.isAbsolute(authority)||/[\r\n\0]/.test(authority))throw new Error('Invalid graphical session environment');
 return {display,authority};
}
