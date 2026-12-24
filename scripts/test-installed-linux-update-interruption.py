"""Destructive acceptance on the disposable tars-acceptance-linux VM only.
Requires the owned fixture SSH/QMP files under .state/linux-vm and a validated
archive already transferred to /home/acceptance/exact-07cf41d.tar.gz.
"""
import subprocess,pathlib,time,json,socket,shlex,os
if os.environ.get('TARS_TEST_OWNED_LINUX_VM')!='true':
 raise RuntimeError('Explicit owned Linux VM reset acceptance required')
root=pathlib.Path('.state/linux-vm')
ssh=['ssh','-i',str(root/'acceptance-ssh'),'-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+str(root/'known-hosts'),'-p','15986','acceptance@127.0.0.1']
def remote(command,timeout=30,check=True):
 result=subprocess.run(ssh+[command],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
 if check and result.returncode:raise RuntimeError(result.stdout.decode(errors='replace')[-5000:])
 return result
if remote('hostname').stdout.strip()!=b'tars-acceptance-linux':raise RuntimeError('Owned Linux VM required')
base='/opt/tars-agent/acceptance';guard='/opt/tars-agent/.tars-agent-update-recovery'
helper='/opt/tars-agent/update-acceptance/resources/tars-install/linux-update.mjs'
archive='/home/acceptance/exact-07cf41d.tar.gz'
checksum=os.environ.get('TARS_TEST_LINUX_ARCHIVE_SHA256','')
if len(checksum)!=64 or any(c not in '0123456789abcdef' for c in checksum):raise RuntimeError('Explicit verified archive SHA256 required')
if remote('sha256sum '+archive).stdout.decode().split()[0]!=checksum:raise RuntimeError('Owned guest archive differs from expected source artifact')
identity=remote('sha256sum /home/acceptance/.local/share/tars-agent/workstation/access-token /home/acceptance/.local/share/tars-agent/workstation/workstation.json').stdout
marker=base+'/resources/owned-rollback-marker'
def qmp_reset():
 s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.settimeout(5);s.connect(str(root/'qmp.sock'));f=s.makefile('rwb',buffering=0);f.readline()
 for request in [{'execute':'qmp_capabilities','id':'cap'},{'execute':'system_reset','id':'reset'}]:
  f.write((json.dumps(request)+'\n').encode())
  while True:
   item=json.loads(f.readline())
   if item.get('id')==request['id']:break
 s.close()
for phase in ['staging','services-stopped','old-moved','new-moved','committed','committed-partial-backup']:
 checkpoint='committed' if phase=='committed-partial-backup' else phase
 print('Starting owned abrupt reset:',phase,flush=True)
 remote('sudo -n test ! -e '+guard+'/journal.json && sudo -n rm -f '+guard+'/checkpoint.json && sudo -n touch '+marker)
 boot=remote('cat /proc/sys/kernel/random/boot_id').stdout.strip()
 args=['sudo','-n','env','ELECTRON_RUN_AS_NODE=1','TARS_TEST_OWNED_LINUX_VM=true','TARS_TEST_UPDATE_CHECKPOINT='+checkpoint,base+'/tars-agent-desktop',helper,'update',base,archive,checksum,'1000','/home/acceptance',':98','/home/acceptance/.Xauthority','/home/acceptance/.local/share/tars-agent/workstation']
 remote('nohup '+shlex.join(args)+' > /home/acceptance/update-'+phase+'.log 2>&1 < /dev/null &')
 deadline=time.monotonic()+180
 while time.monotonic()<deadline:
  result=remote('sudo -n cat '+guard+'/checkpoint.json',check=False)
  try:item=json.loads(result.stdout)
  except ValueError:item={}
  if item.get('phase')==checkpoint:
   (root/('linux-interruption-'+phase+'-checkpoint.json')).write_text(json.dumps(item));break
  time.sleep(1)
 else:
  print(remote('tail -30 /home/acceptance/update-'+phase+'.log',check=False).stdout.decode(errors='replace'));raise RuntimeError('No checkpoint '+phase)
 if phase=='committed-partial-backup':
  cleanup='import json,os; j=json.load(open("/opt/tars-agent/.tars-agent-update-recovery/journal.json")); assert j["phase"]=="committed"; b="/opt/tars-agent/.tars-previous-"+j["transaction"]; [os.unlink(b+"/"+f) for f in ["libffmpeg.so","icudtl.dat"]]; d=os.open(b,os.O_RDONLY|os.O_DIRECTORY); os.fsync(d); os.close(d)'
  remote('sudo -n python3 -c '+shlex.quote(cleanup))
 qmp_reset()
 deadline=time.monotonic()+240;last=''
 while time.monotonic()<deadline:
  try:
   result=remote('cat /proc/sys/kernel/random/boot_id && sudo -n test ! -e '+guard+'/journal.json && systemctl is-active tars-agent-network.service && ELECTRON_RUN_AS_NODE=1 '+base+'/tars-agent-desktop /home/acceptance/verify-preserved.mjs',timeout=20,check=False)
   last=result.stdout.decode(errors='replace')
   if result.returncode==0 and result.stdout.splitlines()[0]!=boot:break
  except (subprocess.TimeoutExpired,IndexError):pass
  time.sleep(3)
 else:
  (root/('linux-interruption-'+phase+'-failure.log')).write_bytes(remote('sudo -n journalctl -u tars-agent-update-recovery -b --no-pager -n 80',check=False).stdout)
  raise RuntimeError('Recovery not ready '+phase+': '+last[-3000:])
 hashes=remote('sha256sum /home/acceptance/.local/share/tars-agent/workstation/access-token /home/acceptance/.local/share/tars-agent/workstation/workstation.json').stdout
 if hashes!=identity:raise RuntimeError('Pairing/configuration changed '+phase)
 exists=remote('sudo -n test -f '+marker,check=False).returncode==0
 if exists!=(not phase.startswith('committed')):raise RuntimeError('Wrong version recovered '+phase)
 cleanup=remote('sudo -n test ! -e /etc/systemd/system/tars-agent-update-recovery.service && echo guardian-clean').stdout.decode().strip()
 evidence={'phase':phase,'newBoot':result.stdout.splitlines()[0].decode(),'authenticatedReady':True,'identityAndConfigurationPreserved':True,'oldVersionMarkerPresent':exists,'guardianCleanup':cleanup}
 (root/('linux-interruption-'+phase+'-verify.json')).write_text(json.dumps(evidence,indent=2))
 print('Passed:',json.dumps(evidence),flush=True)
