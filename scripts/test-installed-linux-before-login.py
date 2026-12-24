"""Owned Ubuntu VM pre-login/update recovery acceptance. Never target a workstation.
Requires the disposable .state/linux-vm fixture and explicit known archive hash.
"""
import subprocess,pathlib,time,json,socket,shlex,os
if os.environ.get('TARS_TEST_OWNED_LINUX_VM')!='true':raise RuntimeError('Explicit owned Linux VM authorization required')
expected=os.environ.get('TARS_TEST_LINUX_ARCHIVE_SHA256','')
if len(expected)!=64 or any(c not in '0123456789abcdef' for c in expected):raise RuntimeError('Explicit verified archive SHA256 required')
root=pathlib.Path('.state/linux-vm')
ssh=['ssh','-i',str(root/'acceptance-ssh'),'-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+str(root/'known-hosts'),'-p','15986']
def remote(command,user='acceptance',timeout=30,check=True):
 result=subprocess.run(ssh+[user+'@127.0.0.1',command],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
 if check and result.returncode:raise RuntimeError(result.stdout.decode(errors='replace')[-3000:])
 return result
if remote('hostname').stdout.strip()!=b'tars-acceptance-linux':raise RuntimeError('Owned VM required')
base='/opt/tars-agent/acceptance';guard='/opt/tars-agent/.tars-agent-update-recovery';state='/home/acceptance/.local/share/tars-agent/workstation'
backup='/root/.ssh/tars-before-login-authorized-keys.backup'
if remote('loginctl show-user acceptance -p Linger --value').stdout.strip()!=b'yes':raise RuntimeError('Owned fixture must initially have linger enabled; refusing to change another setup')
remote('sudo -n test ! -e '+backup+' && sudo -n cp -p /root/.ssh/authorized_keys '+backup+' && sudo -n install -m 600 /home/acceptance/.ssh/authorized_keys /root/.ssh/authorized_keys')
try:
 if remote('id -u',user='root').stdout.strip()!=b'0':raise RuntimeError('Owned root probe unavailable')
 hashes=remote('sha256sum '+state+'/access-token '+state+'/workstation.json').stdout
 boot=remote('cat /proc/sys/kernel/random/boot_id').stdout.strip()
 remote('sudo -n loginctl disable-linger acceptance && sudo -n rm -f '+guard+'/checkpoint.json')
 archive='/home/acceptance/exact-07cf41d.tar.gz';checksum=remote('sha256sum '+archive).stdout.decode().split()[0]
 if checksum!=expected:raise RuntimeError('Owned archive checksum mismatch')
 args=['sudo','-n','env','ELECTRON_RUN_AS_NODE=1','TARS_TEST_OWNED_LINUX_VM=true','TARS_TEST_UPDATE_CHECKPOINT=new-moved',base+'/tars-agent-desktop','/opt/tars-agent/update-acceptance/resources/tars-install/linux-update.mjs','update',base,archive,checksum,'1000','/home/acceptance',':98','/home/acceptance/.Xauthority',state]
 remote('nohup '+shlex.join(args)+' > /home/acceptance/before-login-update.log 2>&1 < /dev/null &')
 deadline=time.monotonic()+180
 while time.monotonic()<deadline:
  value=remote('cat '+guard+'/checkpoint.json',user='root',check=False)
  try:item=json.loads(value.stdout)
  except ValueError:item={}
  if item.get('phase')=='new-moved':break
  time.sleep(1)
 else:raise RuntimeError('No before-login update checkpoint')
 s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.settimeout(5);s.connect(str(root/'qmp.sock'));f=s.makefile('rwb',buffering=0);f.readline()
 for request in [{'execute':'qmp_capabilities','id':'cap'},{'execute':'system_reset','id':'reset'}]:
  f.write((json.dumps(request)+'\n').encode())
  while True:
   item=json.loads(f.readline())
   if item.get('id')==request['id']:break
 s.close()
 deadline=time.monotonic()+180
 while time.monotonic()<deadline:
  try:
   result=remote('cat /proc/sys/kernel/random/boot_id && test ! -e '+guard+'/journal.json && systemctl is-active tars-agent-network.service',user='root',timeout=15,check=False)
   if result.returncode==0 and result.stdout.splitlines()[0]!=boot:break
  except (subprocess.TimeoutExpired,IndexError):pass
  time.sleep(2)
 else:raise RuntimeError('No pre-login recovery')
 checks=remote('test ! -S /run/user/1000/bus && test ! -S /tmp/.X11-unix/X98 && ! systemctl is-active --quiet user@1000.service && test -L /home/acceptance/.config/systemd/user/graphical-session.target.wants/tars-agent-workstation.service && echo pre-login-network-only',user='root').stdout.decode().strip()
 if hashes!=remote('sha256sum '+state+'/access-token '+state+'/workstation.json',user='root').stdout:raise RuntimeError('Pre-login state changed')
 (root/'before-login-recovery-report.json').write_text(json.dumps({'newBoot':result.stdout.splitlines()[0].decode(),'networkReady':True,'graphicalUserStarted':False,'registeredForFutureLogin':True,'identityAndConfigurationPreserved':True,'checks':checks},indent=2))
 print('Passed before login:',checks,flush=True)
 # A real SSH PAM login now starts this fixture user and its owned graphical session.
 deadline=time.monotonic()+90
 while time.monotonic()<deadline:
  result=remote('ELECTRON_RUN_AS_NODE=1 '+base+'/tars-agent-desktop /home/acceptance/verify-preserved.mjs',check=False)
  if result.returncode==0:break
  time.sleep(2)
 else:raise RuntimeError('User login did not restore actual authenticated workstation')
 if hashes!=remote('sha256sum '+state+'/access-token '+state+'/workstation.json').stdout:raise RuntimeError('Post-login state changed')
 print('Passed after real user login: authenticated workstation, configuration and pairing preserved',flush=True)
finally:
 remote('sudo -n loginctl enable-linger acceptance; sudo -n cp -p '+backup+' /root/.ssh/authorized_keys && sudo -n rm '+backup,check=False)
