import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function platformDefaults(platform=process.platform,env=process.env){
  const win=platform==='win32';
  const choose=(values,fallback)=>values.find(p=>p&&fs.existsSync(p))||fallback;
  const programs=[env.PROGRAMFILES,env['PROGRAMFILES(X86)'],env.LOCALAPPDATA].filter(Boolean);
  return {
    pythonExecutable:win?'python':'python3',
    browserExecutable:win?choose(programs.map(p=>path.join(p,'Google','Chrome','Application','chrome.exe')),undefined):'/usr/bin/google-chrome',
    officeExecutable:win?choose(programs.map(p=>path.join(p,'LibreOffice','program','soffice.exe')),'soffice.exe'):'libreoffice',
    desktopDisplay:win?'windows':env.DISPLAY||null,
    desktopXauthority:env.XAUTHORITY||path.join(os.homedir(),'.Xauthority'),
  };
}
