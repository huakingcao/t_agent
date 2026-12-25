// Native dependencies resolve these names outside R8's Java call graph.
// Inspect class definitions in the exact packaged DEX, not mapping files or Java references.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
const apk=path.resolve(process.argv[2]||'android/client/build/outputs/apk/release/client-release-unsigned.apk');
const script=String.raw`
import zipfile,struct,sys,re
required={'Lorg/jni_zero/JniZero;':{'init','crashIfMultiplexingMisaligned'},'Lorg/jni_zero/CommonApis;':{'mapToArray','arrayToMap'},'Lorg/webrtc/PeerConnectionFactory;':{'initialize'}}
found={}
def uint(data,offset):return struct.unpack_from('<I',data,offset)[0]
def uleb(data,offset):
 value=0
 for shift in range(0,35,7):
  byte=data[offset];offset+=1;value|=(byte&127)<<shift
  if byte<128:return value,offset
 raise ValueError('Invalid DEX integer')
with zipfile.ZipFile(sys.argv[1]) as archive:
 dexes=[n for n in archive.namelist() if re.fullmatch(r'classes[0-9]*\.dex',n)]
 if not dexes:raise RuntimeError('No packaged DEX')
 for name in dexes:
  data=archive.read(name)
  if not data.startswith(b'dex\n') or len(data)>96*1024*1024:raise RuntimeError('Unsupported DEX')
  strings=[]
  for i in range(uint(data,0x38)):
   pos=uint(data,uint(data,0x3c)+i*4);_,pos=uleb(data,pos);end=data.index(b'\0',pos)
   strings.append(data[pos:end].decode('utf-8',errors='replace'))
  types=[strings[uint(data,uint(data,0x44)+i*4)] for i in range(uint(data,0x40))]
  methods=uint(data,0x5c)
  for i in range(uint(data,0x60)):
   offset=uint(data,0x64)+i*32;descriptor=types[uint(data,offset)]
   if descriptor not in required:continue
   pos=uint(data,offset+24)
   if not pos:raise RuntimeError('Required JNI class has no class data')
   counts=[]
   for unused in range(4):count,pos=uleb(data,pos);counts.append(count)
   for unused in range(counts[0]+counts[1]):_,pos=uleb(data,pos);_,pos=uleb(data,pos)
   names=set()
   for count in counts[2:]:
    index=0
    for unused in range(count):
     diff,pos=uleb(data,pos);index+=diff;_,pos=uleb(data,pos);_,pos=uleb(data,pos)
     names.add(strings[uint(data,methods+index*8+4)])
   found[descriptor]=names
for descriptor,names in required.items():
 if descriptor not in found or not names.issubset(found[descriptor]):raise RuntimeError('Packaged native JNI ABI missing: '+descriptor)
print('Exact packaged DEX retains native JNI entry classes and methods.')
`;
let result;
try{result=await promisify(execFile)(process.env.TARS_PYTHON||(process.platform==='win32'?'python':'python3'),['-c',script,apk],{timeout:30000,maxBuffer:1024*1024});}catch(error){throw new Error((error.stderr||'Native JNI package verification failed').trim(),{cause:undefined})}
console.log(result.stdout.trim());
