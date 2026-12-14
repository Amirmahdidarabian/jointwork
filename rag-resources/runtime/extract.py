"""Local extraction. Run only on reviewed PDFs, in a folder containing docs and tessdata."""
from pathlib import Path
import math, os, re, sys, json, unicodedata, time, hashlib
os.environ['OMP_THREAD_LIMIT']='1'
sys.path.insert(0,str(Path('native').resolve()))
import pymupdf
from concurrent.futures import ProcessPoolExecutor
cache={}
api=None
def clean(s):
 s=unicodedata.normalize('NFKC',s).translate(str.maketrans("يكى","یکی"))
 return re.sub(r'\s+',' ',s).strip()
def page(item):
 global api
 name,num,key,mode=item
 base=Path('pages')/name
 base.mkdir(parents=True,exist_ok=True)
 out=base/f'{num+1}.json'
 if out.exists() and json.loads(out.read_text(encoding='utf8'))['hash']==key:return
 if name not in cache:cache[name]=pymupdf.open('docs/'+name+'.pdf')
 p=cache[name][num]
 s=clean(p.get_text())
 kind='pdf';confidence=None
 if len(re.findall(r'[آ-یa-zA-Z]',s))<45 and name!='SCL-2':
  pix=p.get_pixmap(matrix=pymupdf.Matrix(1340/p.rect.width,1340/p.rect.width),colorspace=pymupdf.csGRAY,alpha=False)
  if mode=='js':
   Path('images').mkdir(exist_ok=True)
   pix.save('images/'+name+'_'+str(num+1)+'.png')
   return
  import tesserocr
  if api is None:api=tesserocr.PyTessBaseAPI(path=str(Path('tessdata').resolve()),lang='fas',psm=tesserocr.PSM.AUTO)
  api.SetImageBytes(pix.samples,pix.width,pix.height,1,pix.stride)
  s=clean(api.GetUTF8Text());confidence=api.MeanTextConf();kind='ocr';api.Clear()
 out.write_text(json.dumps(dict(page=num+1,text=s,method=kind,confidence=confidence,hash=key),ensure_ascii=False),encoding='utf8')
if __name__=='__main__':
 mode=sys.argv[1] if len(sys.argv)>1 else 'native'
 sets=[]; manifest={}
 for f in sorted(Path('docs').glob('*.pdf')):
  if f.open('rb').read(5)!=b'%PDF-' or f.stem in ('EQ1','EQ6'):continue
  if f.stem in ('R09','R10') and f.stat().st_size not in [70895250,71208794]:continue
  with pymupdf.open(f) as d:
   if d.is_repaired or d.needs_pass:print('check',f,flush=True)
   key=hashlib.sha256(f.read_bytes()).hexdigest()
   manifest[f.stem]=[key,len(d)]
   sets.append([(f.stem,n,key,mode) for n in range(len(d))])
 Path('pages').mkdir(exist_ok=True)
 Path('pages/state.json').write_text(json.dumps(manifest),encoding='utf8')
 work=sorted(sum(sets,[]),key=lambda t:t[1])
 print('pages',len(work),flush=True);start=time.time()
 with ProcessPoolExecutor(max_workers=10) as ex:
  for i,_ in enumerate(ex.map(page,work,chunksize=2)):
   if i%250==0:print(i,round(time.time()-start),flush=True)
