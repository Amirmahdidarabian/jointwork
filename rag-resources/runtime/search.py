"""Public reference search only. Private records never enter the common index."""
import os,sys,json,sqlite3,re,unicodedata,time,hashlib
from pathlib import Path
BASE=Path(__file__).resolve().parent
os.environ['TOKENIZERS_PARALLELISM']='false'
os.environ['OMP_NUM_THREADS']='1'
os.environ['OPENBLAS_NUM_THREADS']='1'
sys.path.insert(0,str(BASE/'engine'))
def norm(s):
 s=unicodedata.normalize('NFKC',s).lower().translate(str.maketrans('يكۀأإآؤى۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','یکهاااوی01234567890123456789'))
 s=re.sub('[\u064b-\u065fـ]','',s)
 return ' '.join(re.findall('[a-z0-9\u0621-\u063a\u0641-\u064a\u067e\u0686\u0698\u06a9\u06af\u06cc]+',s))
def vectorizer():
 import numpy as np,onnxruntime as ort
 from tokenizers import Tokenizer
 t=Tokenizer.from_file(str(BASE/'encoder/tokenizer.json'))
 t.enable_truncation(max_length=144)
 t.enable_padding(pad_id=1,pad_token='<pad>')
 o=ort.SessionOptions();o.intra_op_num_threads=6 if '--build' in sys.argv else 2
 o.inter_op_num_threads=1
 s=ort.InferenceSession(str(BASE/'encoder/model_int8.onnx'),o,providers=['CPUExecutionProvider'])
 def embed(lines):
  x=t.encode_batch(lines)
  ids=np.array([e.ids for e in x],dtype=np.int64)
  masks=np.array([e.attention_mask for e in x],dtype=np.int64)
  params={'input_ids':ids,'attention_mask':masks,'token_type_ids':np.zeros_like(ids)}
  v=s.run(None,{i.name:params[i.name] for i in s.get_inputs()})[0]
  a=(v*masks[:,:,None].astype('float32')).sum(axis=1)/masks.sum(axis=1,keepdims=True)
  return (a/np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1e-8)).astype('float32')
 return embed
def build(src):
 import numpy as np
 encode=vectorizer()
 rows=[json.loads(line) for line in Path(src).read_text(encoding='utf8').splitlines() if line.strip()]
 assert len({r['id'] for r in rows})==len(rows)>0
 tmp=BASE/'staging.sqlite'
 db=sqlite3.connect(tmp)
 db.executescript('DROP TABLE IF EXISTS docs; DROP TABLE IF EXISTS terms; CREATE TABLE docs(id integer primary key,g integer,kind text,data text,v blob);CREATE VIRTUAL TABLE terms USING fts5(title,body, tokenize="unicode61");')
 mem=sqlite3.connect(BASE/'memo.sqlite');mem.execute('CREATE TABLE IF NOT EXISTS cache(k text primary key,v blob)')
 now=time.time()
 for j in range(0,len(rows),20):
  batch=rows[j:j+20]; lines=['passage: '+x['title']+' '+x['text'][:600] for x in batch]
  keys=[hashlib.sha256(t.encode()).hexdigest() for t in lines]
  cached=dict(mem.execute('SELECT k,v FROM cache WHERE k IN ('+','.join(['?']*len(keys))+')',keys))
  miss=[i for i,k in enumerate(keys) if k not in cached]
  if miss:
   for i,vec in zip(miss,encode([lines[i] for i in miss])):cached[keys[i]]=vec.tobytes()
   mem.executemany('insert or replace into cache values(?,?)',[(keys[i],cached[keys[i]]) for i in miss])
   mem.commit()
  for i,r in enumerate(batch):
   db.execute('insert into docs values(?,?,?,?,?)',(j+i+1,r['group'],r['kind'],json.dumps(r,ensure_ascii=False),cached[keys[i]]))
   db.execute('insert into terms(rowid,title,body) values(?,?,?)',(j+i+1,norm(r['title']),norm(r['text'])))
  if j%500==0:print(j,len(rows),round(time.time()-now),flush=True)
 mem.close();db.commit();assert db.execute('pragma integrity_check').fetchone()[0]=='ok';db.close()
 tmp.replace(BASE/'knowledge.sqlite')
def search(args):
 q=args['q'];g=int(args.get('group') or 0);kind=args.get('kind','')
 text=norm(q)
 skip=set('در به از برای و که یا با من چطور چگونه را چه باید است هست دارد شرایط یک درباره این می شود ها های کدام چیست میخواهم لطفا مورد نیاز کنم می توان'.split())
 tokens=list(dict.fromkeys(t for t in text.split() if t not in skip))[:20]
 if not tokens:return {'items':[],'engine':'lexical'}
 db=sqlite3.connect((BASE/'knowledge.sqlite').as_uri()+'?mode=ro',uri=True)
 where='(?=0 or docs.g=?) and (?="" or docs.kind=?)'
 flt=[g,g,kind,kind]
 groups=args.get('groups') or []
 if groups:
  if any(type(x)!=int or not 1<=x<=15 for x in groups) or len(groups)>15: raise ValueError('groups')
  where+=' AND docs.g IN ('+','.join(['?']*len(groups))+')'
  flt.extend(groups)
 hidden=args.get('disabled') or []
 if hidden:
  where+=" AND COALESCE(json_extract(docs.data,'$.doc'),'') NOT IN ("+','.join(['?']*len(hidden))+')'
  flt.extend(hidden)
 sql='select terms.rowid,bm25(terms,5,1) from terms join docs on terms.rowid=docs.id where terms match ? and '+where
 terms=' OR '.join('"'+t+'"'+('*' if len(t)>=4 and not t.isdigit() else '') for t in tokens)
 lex={i:-r for i,r in db.execute(sql+' order by 2 limit 100',[terms]+flt)}
 if not kind or kind=='guide':
  for i,r in db.execute(sql+" AND docs.kind='guide' order by 2 limit 8",['title : ('+terms+')']+flt):
   lex.setdefault(i,-r)
 semantic={}
 try:
  import numpy as np
  query=vectorizer()(['query: '+q])[0]
  vectors=db.execute('select id,v from docs where '+where,flt).fetchall()
  if vectors:
   mat=np.frombuffer(b''.join(v for i,v in vectors),dtype=np.float32).reshape(len(vectors),-1)
   scores=mat@query
   semantic={vectors[i][0]:float(s) for i,s in enumerate(scores)}
 except (ImportError,RuntimeError,OSError,ValueError):pass
 pool=set(lex)|{i for i in sorted(semantic,key=semantic.get,reverse=True)[:30] if semantic[i]>.83}
 result=[]
 for i in pool:
  r=json.loads(db.execute('select data from docs where id=?',(i,)).fetchone()[0])
  title=norm(r['title']);body=norm(r['text'])
  words=set((title+' '+body).split());hits=sum(t in words for t in tokens)
  if not hits and i not in lex:continue
  if any(t.isdigit() and len(t)==4 and t.startswith('14') and r['group']==7 and t not in title.split() for t in tokens):continue
  if any(t.isdigit() and t not in words for t in tokens):continue
  phrase=' '.join(tokens)
  score=(lex.get(i,0)/max(max(lex.values(),default=1),1))*3+3*hits/len(tokens)+15*(semantic.get(i,.72)-.72)
  score+=4*(phrase in title)+1.2*(phrase in body)+1.5*sum(t in title.split() for t in tokens)/len(tokens)
  if len(tokens)>1 and hits/len(tokens)<.35:continue
  result.append((score,r))
 db.close()
 result.sort(key=lambda t:(t[1]['kind']=='pending',-t[0],t[1]['id']))
 unique={}
 for score,r in result:
  key=(r.get('doc'),r['page']) if r.get('doc') else r['id']
  unique.setdefault(key,r)
 ranked=list(unique.values())
 page=ranked[:10]
 # Keep an exact matching guide available when scans of one book fill the first page.
 if page and all(h.get('method')=='ocr' for h in page):
  guide=next((h for h in ranked[10:] if h['kind']=='guide' and phrase in norm(h['title'])),None)
  if guide:page[-1]=guide
 return dict(engine='hybrid' if semantic else 'lexical',items=page)
if __name__=='__main__':
 if '--build' in sys.argv:build(sys.argv[-1])
 else:print(json.dumps(search(json.loads(sys.stdin.buffer.read().decode('utf8'))),ensure_ascii=True))
