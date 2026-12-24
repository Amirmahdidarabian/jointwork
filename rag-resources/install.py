"""Restore the published public RAG package outside the Git checkout."""
import argparse, gzip, hashlib, json, shutil, subprocess, sys, tempfile, urllib.request, zipfile
from pathlib import Path

HERE=Path(__file__).resolve().parent
def sha(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def download(url,dest,digest):
 if dest.is_file() and sha(dest)==digest:return
 dest.parent.mkdir(parents=True,exist_ok=True)
 temp=dest.with_suffix(dest.suffix+'.download')
 req=urllib.request.Request(url,headers={'User-Agent':'Jointwork/1.0'})
 with urllib.request.urlopen(req,timeout=120) as response,temp.open('wb') as out:shutil.copyfileobj(response,out)
 if sha(temp)!=digest:raise ValueError(f'Checksum mismatch: {dest.name}')
 temp.replace(dest)
def restore_index(target, name, digest):
 if target.is_file() and sha(target)==digest:return
 parts=sorted((HERE/'runtime').glob(name+'.gz.*'))
 if not parts:raise ValueError(f'Missing index parts: {name}')
 with tempfile.TemporaryFile() as joined:
  for part in parts:
   with part.open('rb') as f:shutil.copyfileobj(f,joined)
  joined.seek(0)
  temp=target.with_suffix('.next')
  with gzip.GzipFile(fileobj=joined) as f,temp.open('wb') as out:shutil.copyfileobj(f,out)
  if sha(temp)!=digest:raise ValueError(f'Index checksum mismatch: {name}')
  temp.replace(target)

def main():
 parser=argparse.ArgumentParser()
 parser.add_argument('destination',type=Path)
 parser.add_argument('--skip-pdfs',action='store_true',help='Use if original PDFs have already been transferred separately')
 args=parser.parse_args()
 root=args.destination.resolve()
 if root==HERE or HERE in root.parents:raise ValueError('Choose a separate RAG directory outside rag-resources')
 root.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(HERE/'Jointwork-Templates.zip') as archive:
  for name in archive.namelist():
   if not (root/name).resolve().is_relative_to(root):raise ValueError('Unsafe template path')
   archive.extract(name,root)
 for name in ('sources.json','groups.json','files.json','labels.json','passages.jsonl','regulations.jsonl','metadata.csv','metadata.xlsx','regulations-coverage.json','pending.csv','evaluation.csv','index.html','README.fa.md','Jointwork-Templates.zip'):
  shutil.copy2(HERE/name,root/name)
 runtime=root/'runtime'
 runtime.mkdir(exist_ok=True)
 for name in ('extract.py','search.py','readpage.py','regulations.py','model.json'):
  shutil.copy2(HERE/'runtime'/name,runtime/name)
 assets=json.loads((HERE/'assets-sha256.json').read_text('utf8'))
 for name in ('knowledge.sqlite','regulations.sqlite'):restore_index(runtime/name,name,assets['runtime/'+name])
 model=json.loads((runtime/'model.json').read_text('utf8'))
 base='https://huggingface.co/'+model['id']+'/resolve/'+model['sha']+'/'
 for name,url in [('runtime/encoder/model_int8.onnx',base+'onnx/model_quantized.onnx'),('runtime/encoder/tokenizer.json',base+'tokenizer.json'),
 ('runtime/tessdata/fas.traineddata','https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/fas.traineddata'),
 ('runtime/tessdata/eng.traineddata','https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata')]:
  try:download(url,root/name,assets[name])
  except Exception as e:print(f'Asset {name}: {e}',file=sys.stderr);raise
 subprocess.check_call([sys.executable,'-m','pip','install','--target',str(runtime/'engine'),'numpy','onnxruntime','tokenizers'])
 subprocess.check_call([sys.executable,'-m','pip','install','--target',str(runtime/'native'),'PyMuPDF','tesserocr'])
 if not args.skip_pdfs:
  failures=[]
  for source in json.loads((root/'sources.json').read_text('utf8')):
   print('Source',source['id'],flush=True)
   try:download(source['url'],root/source['path'],source['sha256'])
   except Exception as error:failures.append((source['id'],str(error)))
  if failures:raise SystemExit('Some PDFs need original copies: '+str(failures))
 print('Ready:',root)
if __name__=='__main__':main()
