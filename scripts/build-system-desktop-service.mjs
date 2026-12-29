import {execFileSync} from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
const root=process.cwd(),directory=path.join(root,'desktop/system-service');
const go=process.env.TARS_GO||path.join(root,'.state/toolchains/go/bin/go');
execFileSync(go,['mod','tidy'],{cwd:directory,stdio:'inherit'});
execFileSync(go,['build','-trimpath','-ldflags=-s -w','-o',path.join(root,'desktop/src/tars-system-desktop.exe'),'.'],{cwd:directory,stdio:'inherit',env:{...process.env,GOOS:'windows',GOARCH:'amd64',CGO_ENABLED:'0'}});
console.log('Built fixed-command Windows SCM desktop gateway wrapper.');

fs.copyFileSync(path.join(root,'desktop/src/tars-system-desktop.exe'),path.join(root,'desktop/src/tars-power-control.exe'));
