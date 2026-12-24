"""Signed-update acceptance on the disposable Linux VM; never a user workstation.
Fixture archive/manifests must already be staged in /home/acceptance/signed-update-test.
The signing key is test-only and is not installed in the guest.
"""
import os,pathlib,subprocess,shlex,json,time,socket,hashlib
if os.environ.get('TARS_TEST_OWNED_LINUX_VM')!='true':raise RuntimeError('Explicit owned VM permission required')
root=pathlib.Path('.state/linux-vm')
ssh=['ssh','-i',str(root/'acceptance-ssh'),'-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+str(root/'known-hosts'),'-p','15986','acceptance@127.0.0.1']
def remote(command,timeout=30,check=True):
 result=subprocess.run(ssh+[command],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
 if check and result.returncode:raise RuntimeError(result.stdout.decode(errors='replace')[-5000:])
 return result
if remote('hostname').stdout.strip()!=b'tars-acceptance-linux':raise RuntimeError('Wrong VM')
base='/opt/tars-agent/acceptance';fixture='/home/acceptance/signed-update-test';state='/home/acceptance/.local/share/tars-agent/workstation'
helper='/opt/tars-agent/update-acceptance/resources/tars-install/linux-update.mjs';guard='/opt/tars-agent/.tars-agent-update-recovery'
expected=os.environ.get('TARS_TEST_LINUX_SIGNED_FIXTURE_SHA256','')
if len(expected)!=64 or remote('sha256sum '+fixture+'/signed-fixture.tar.gz').stdout.decode().split()[0]!=expected:raise RuntimeError('Explicit fixture archive checksum required')
identity=remote('sha256sum '+state+'/access-token '+state+'/workstation.json').stdout
args=['sudo','-n','env','ELECTRON_RUN_AS_NODE=1',base+'/tars-agent-desktop',helper,'update-signed',base]
def command(archive,manifest):return shlex.join(args+[archive,manifest,'1000','/home/acceptance',':98','/home/acceptance/.Xauthority',state])
def healthy():
 remote('ELECTRON_RUN_AS_NODE=1 '+base+'/tars-agent-desktop /home/acceptance/verify-preserved.mjs')
 if remote('sha256sum '+state+'/access-token '+state+'/workstation.json').stdout!=identity:raise RuntimeError('Identity or configuration changed')
report={'fixtureArchiveSha256':expected,'negativeCases':[]}
remote('printf corrupt > '+fixture+'/corrupt.tar.gz')
for label,archive,manifest,reason in [
 ('signed-hash-mismatch','corrupt.tar.gz','valid.json','checksum'),
 ('same-sequence-substitution','signed-fixture.tar.gz','substituted.json','newer'),
 ('signed-downgrade','signed-fixture.tar.gz','downgrade.json','newer')]:
 result=remote(command(fixture+'/'+archive,fixture+'/'+manifest),timeout=120,check=False)
 (root/('signed-'+label+'.log')).write_bytes(result.stdout)
 if result.returncode==0 or reason not in result.stdout.decode(errors='replace'):raise RuntimeError('Negative case not rejected: '+label)
 healthy();report['negativeCases'].append(label);print('Passed negative case:',label,flush=True)
boot=remote('cat /proc/sys/kernel/random/boot_id').stdout.strip()
remote('sudo -n rm -f '+guard+'/checkpoint.json')
checkpoint=command(fixture+'/signed-fixture.tar.gz',fixture+'/valid.json').replace('env ELECTRON_RUN_AS_NODE=1','env ELECTRON_RUN_AS_NODE=1 TARS_TEST_OWNED_LINUX_VM=true TARS_TEST_UPDATE_CHECKPOINT=new-moved')
remote('nohup '+checkpoint+' > '+fixture+'/interrupted.log 2>&1 < /dev/null &')
deadline=time.monotonic()+240
while time.monotonic()<deadline:
 result=remote('sudo -n cat '+guard+'/checkpoint.json',check=False)
 try:value=json.loads(result.stdout)
 except ValueError:value={}
 if value.get('phase')=='new-moved':break
 time.sleep(1)
else:raise RuntimeError('Signed update checkpoint missing: '+remote('tail -25 '+fixture+'/interrupted.log').stdout.decode(errors='replace'))
s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.settimeout(5);s.connect(str(root/'qmp.sock'));f=s.makefile('rwb',buffering=0);f.readline()
for request in [{'execute':'qmp_capabilities','id':'cap'},{'execute':'system_reset','id':'reset'}]:
 f.write((json.dumps(request)+'\n').encode())
 while True:
  value=json.loads(f.readline())
  if value.get('id')==request['id']:break
s.close();deadline=time.monotonic()+240
while time.monotonic()<deadline:
 try:
  result=remote('cat /proc/sys/kernel/random/boot_id && sudo -n test ! -f '+guard+'/journal.json && ELECTRON_RUN_AS_NODE=1 '+base+'/tars-agent-desktop /home/acceptance/verify-preserved.mjs',timeout=20,check=False)
  if result.returncode==0 and result.stdout.splitlines()[0]!=boot:break
 except (subprocess.TimeoutExpired,IndexError):pass
 time.sleep(3)
else:raise RuntimeError('Signed update did not recover after hard reset')
healthy();policy=json.loads(remote('cat '+base+'/resources/tars-service/update-trust.json').stdout)
if policy['installedSequence']!=1:raise RuntimeError('Interrupted update did not roll back installed policy')
report['hardResetRollback']=True;print('Passed signed hard-reset rollback, identity/configuration preserved',flush=True)
result=remote(command(fixture+'/signed-fixture.tar.gz',fixture+'/valid.json'),timeout=360)
(root/'signed-success-after-interruption.log').write_bytes(result.stdout)
healthy();policy=json.loads(remote('cat '+base+'/resources/tars-service/update-trust.json').stdout)
if policy['installedSequence']!=2:raise RuntimeError('Completed update policy sequence not installed')
report['exactManifestRetry']=True;print('Passed exact signed retry and authenticated update',flush=True)
result=remote(command(fixture+'/signed-fixture.tar.gz',fixture+'/valid.json'),timeout=60,check=False)
if result.returncode==0 or b'newer' not in result.stdout:raise RuntimeError('Completed release was replayed')
healthy();report['completedReplayRejected']=True;report['identityAndConfigurationPreserved']=True
(root/'signed-update-report.json').write_text(json.dumps(report,indent=2))
print('Signed update VM acceptance passed',flush=True)
