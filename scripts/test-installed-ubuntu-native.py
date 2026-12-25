"""Exercise the owned Ubuntu installation over Android's embedded VPN."""
import hashlib
import json
import os
import pathlib
import subprocess

if os.environ.get('TARS_TEST_AUTHORIZED_UBUNTU') != 'tars-agent-acceptance-ubuntu':
    raise RuntimeError('Explicit authorized disposable Ubuntu host required')
root = pathlib.Path(__file__).resolve().parent.parent
state = root / '.state/linux-vm'
adb = '/home/tars/Android/Sdk/platform-tools/adb'
device = 'emulator-5556'
ssh = ['ssh', '-i', str(state / 'acceptance-ssh'), '-o', 'BatchMode=yes',
       '-o', 'ConnectTimeout=5', '-o', 'StrictHostKeyChecking=yes',
       '-o', 'UserKnownHostsFile=' + str(state / 'known-hosts'),
       '-p', '15986', 'acceptance@127.0.0.1']


def execute(args, timeout=30):
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    if result.returncode:
        raise RuntimeError('Acceptance subprocess failed; inspect the retained private log')
    return result.stdout.decode()


if execute(ssh + ['hostname']).strip() != 'tars-acceptance-linux':
    raise RuntimeError('Wrong Ubuntu VM')
report = {'sourceCommit': execute(['git', '-C', str(root), 'rev-parse', 'HEAD']).strip(),
          'trackedDiffSha256': hashlib.sha256(subprocess.check_output(['git', '-C', str(root), 'diff', 'HEAD', '--'])).hexdigest(),
          'uncommittedChanges': bool(execute(['git', '-C', str(root), 'status', '--porcelain']).strip()),
          'host': 'tars-agent-acceptance-ubuntu', 'device': device, 'builds': {}, 'tests': []}
for package, artifact in [
    ('com.tars.agentremote', 'android/client/build/outputs/apk/benchmark/client-benchmark.apk'),
    ('com.tars.agentremote.test', 'android/client/build/outputs/apk/androidTest/benchmark/client-benchmark-androidTest.apk'),
]:
    expected = hashlib.sha256((root / artifact).read_bytes()).hexdigest()
    location = execute([adb, '-s', device, 'shell', 'pm', 'path', package]).strip()
    if not location.startswith('package:/data/app/') or '\n' in location:
        raise RuntimeError('Expected one installed owned acceptance APK')
    actual = execute([adb, '-s', device, 'shell', 'sha256sum', location[8:]]).split()[0]
    if actual != expected:
        raise RuntimeError('Installed APK differs from acceptance artifact')
    report['builds'][package] = expected

base = '/opt/tars-agent/acceptance'
code = (
    "import {InstalledWorkstationClient} from '" + base + "/resources/tars-service/installed-workstation.mjs';"
    "import {installedRuntime} from '" + base + "/resources/tars-service/runtime.mjs';"
    "const runtime=await installedRuntime('" + base + "/resources/tars-runtime');"
    "const c=new InstalledWorkstationClient({root:runtime.root,"
    "stateDirectory:'/home/acceptance/.local/share/tars-agent/workstation'});"
    "console.log(JSON.stringify({token:await c.pairingKey()}));"
)
import shlex
token = json.loads(execute(ssh + [shlex.join(['env', 'ELECTRON_RUN_AS_NODE=1', base + '/tars-agent-desktop', '--input-type=module', '-e', code])]))['token']
endpoint = 'https://tars-agent-acceptance-ubuntu.tail83106a.ts.net/'
for name, filename, test in [
    ('network', 'private-network-acceptance.json', 'EmbeddedUbuntuNetworkTest'),
    ('media', 'product-media-credentials.json', 'NativeVideoInteractionTest#nativeVideoAndSameLeaseCompatibility'),
]:
    private = state / ('staged-' + filename)
    external = '/sdcard/Android/data/com.tars.agentremote/files/' + filename
    try:
        with os.fdopen(os.open(private, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as file:
            json.dump({'endpoint': endpoint, 'token': token}, file)
        execute([adb, '-s', device, 'shell', 'mkdir', '-p', str(pathlib.PurePosixPath(external).parent)])
        execute([adb, '-s', device, 'push', str(private), external])
        private.unlink()
        output = execute([adb, '-s', device, 'shell', 'am', 'instrument', '-w', '-r',
                          '-e', 'ownedDesktopFixture', ':98', '-e', 'authorizedTemporaryNode',
                          'tars-agent-acceptance-android', '-e', 'ownedUbuntuHost',
                          'tars-agent-acceptance-ubuntu', '-e', 'class', 'com.tars.agent.mobile.' + test,
                          'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'], timeout=240)
        (state / ('installed-ubuntu-' + name + '.log')).write_text(output)
        if 'OK (1 test)' not in output:
            raise RuntimeError('Installed Ubuntu ' + name + ' acceptance failed; inspect private log')
        report['tests'].append(name)
        print('Passed actual installed Ubuntu embedded VPN:', name, flush=True)
    finally:
        private.unlink(missing_ok=True)
        subprocess.run([adb, '-s', device, 'shell', 'rm', '-f', external], capture_output=True, timeout=30)
(state / 'installed-ubuntu-native-result.json').write_text(json.dumps(report, indent=2))
