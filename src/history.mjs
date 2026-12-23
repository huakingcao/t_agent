import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
// SQLite is opened read-only; joins preserve desktop project and pin metadata.
export class History {
  constructor(config) { this.config = config; }
  async read(id = null, metadataOnly = false) {
    if (id !== null && !/^[\w-]{8,100}$/.test(id)) throw new Error('无效会话 ID');
    const script = `import sqlite3,json,sys,pathlib
home=pathlib.Path(sys.argv[1]); ident=sys.argv[2]
db=home/'state_5.sqlite'
if not db.exists(): print(json.dumps([])); sys.exit(0)
c=sqlite3.connect(db.resolve().as_uri()+'?mode=ro',uri=True);c.row_factory=sqlite3.Row
cols={r[1] for r in c.execute('PRAGMA table_info(threads)')}
fields=[x for x in ['id','title','cwd','model','model_provider','updated_at','archived','is_pinned','project_id','rollout_path','preview','source'] if x in cols]
rows=[dict(r) for r in c.execute('SELECT '+','.join(fields)+' FROM threads '+('WHERE id=?' if ident else '')+' ORDER BY updated_at DESC LIMIT 500', (ident,) if ident else ())]
if not ident:
 for r in rows:r.pop('rollout_path',None)
elif sys.argv[3]!='metadata':
 for r in rows:
  msgs=[];p=pathlib.Path(r.pop('rollout_path',''))
  try:
   resolved=p.resolve(); resolved.relative_to(home.resolve())
   with resolved.open() as f:
    for line in f:
     try:
      ev=json.loads(line);v=ev.get('payload',{})
      if ev.get('type')=='response_item' and v.get('type')=='message':
       texts=[a.get('text','') for a in v.get('content',[]) if isinstance(a,dict)]
       if v.get('role') in ['user','assistant']:msgs.append({'role':v['role'],'text':'\\n'.join(texts)[:20000],'time':ev.get('timestamp')})
     except (ValueError,TypeError):pass
   r['messages']=msgs[-200:];r['historyAvailable']=True
  except (OSError,ValueError):r['messages']=[];r['historyAvailable']=False
print(json.dumps(rows,ensure_ascii=False))`;
    const { stdout } = await run(this.config.pythonExecutable||(process.platform==='win32'?'python':'python3'), ['-c',script,this.config.codexHome,id || '',metadataOnly?'metadata':'messages'], { timeout:15000, maxBuffer:12*1024*1024,env:{...process.env,PYTHONIOENCODING:'utf-8'} });
    const rows = JSON.parse(stdout);
    return id ? rows[0] || null : rows;
  }
}
