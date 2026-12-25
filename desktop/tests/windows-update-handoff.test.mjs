import test from 'node:test';
import assert from 'node:assert/strict';
import {windowsUpdateHandoff,windowsUpdateReceiptPath,parseWindowsUpdateReceipt} from '../src/windows-update-handoff.mjs';
const identity={installation:'C:\\Program Files\\Tars Agent',archive:"C:\\Users\\Owner\\update's; $(bad)\\release.archive",
 manifest:'C:\\Users\\Owner\\update\\release.json',state:'C:\\Users\\Owner\\workstation',owner:'S-1-5-21-1-2-3-1001',programFiles:'C:\\Program Files',systemRoot:'C:\\Windows'};
test('system receipts cannot bind another task or accept oversized or unknown status',()=>{
 const task='TarsAgentUpdate-'+ 'a'.repeat(24);
 const value={schema:1,task,phase:'failed',message:'Previous installation restored'};
 assert.deepEqual(parseWindowsUpdateReceipt(JSON.stringify(value),task),{phase:value.phase,message:value.message});
 for(const patch of [{task:'other'},{phase:'arbitrary'},{message:'x'.repeat(513)},{schema:2}])assert.throws(()=>parseWindowsUpdateReceipt(JSON.stringify({...value,...patch}),task));
 assert.throws(()=>parseWindowsUpdateReceipt(' '.repeat(4097),task));
});
test('Windows update uses encoded literal arguments and an elevated durable task handoff',()=>{
 const result=windowsUpdateHandoff(identity);
 assert.equal(result.command,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
 assert.match(result.task,/^TarsAgentUpdate-[a-f0-9]{24}$/);assert.ok(Object.isFrozen(result.args));
 const outer=Buffer.from(result.args.at(-1),'base64').toString('utf16le');
 assert.ok(outer.includes('-Verb RunAs'));assert.ok(outer.includes('-Wait -PassThru'));
 const payload=Buffer.from(outer.match(/'-EncodedCommand','([A-Za-z0-9+/=]+)'/)[1],'base64').toString('utf16le');
 assert.ok(payload.includes("-Archive 'C:\\Users\\Owner\\update''s; $(bad)\\release.archive'"));
 assert.ok(payload.includes('windows-update-handoff.ps1'));assert.ok(payload.includes('-SignedManifest'));assert.ok(!payload.includes('-ArchiveSha256'));
 assert.equal(windowsUpdateReceiptPath('C:\\ProgramData',result.task),'C:\\ProgramData\\TarsAgent\\UpdateHandoffs\\'+result.task+'.json');
});
test('Windows handoff rejects foreign installs, nonlocal paths, system owners and receipt traversal',()=>{
 for(const patch of [{installation:'C:\\Users\\Owner\\App'},{installation:'C:\\Program Files\\.hidden'},
  {archive:'\\\\server\\share\\file'},{manifest:'C:\\Users\\Owner\\..\\other'},
  {state:identity.installation+'\\state'},{owner:'S-1-5-18'},{owner:'administrator'},
  {systemRoot:'C:\\Windows\ncommand'},{programFiles:'relative'},{archive:'C:\\Users\\Owner\\file:stream'},
  {archive:'C:\\Users\\Owner\\'+'a'.repeat(2048)}])assert.throws(()=>windowsUpdateHandoff({...identity,...patch}));
 assert.throws(()=>windowsUpdateReceiptPath('C:\\ProgramData','../other'));
});
