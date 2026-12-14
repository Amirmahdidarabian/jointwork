"""Read one project page in memory. The app supplies an authorized local path through stdin."""
import sys,json,os,math,re,unicodedata
from pathlib import Path
BASE=Path(__file__).resolve().parent
sys.path[:0]=[str(BASE/'native'),str(BASE/'engine')]
os.environ['OMP_THREAD_LIMIT']='1'
import pymupdf
pymupdf.TOOLS.mupdf_display_errors(False)
pymupdf.TOOLS.mupdf_display_warnings(False)
def extract(args):
 n=args["page"];path=Path(args["file"])
 if not path.is_file() or path.stat().st_size>100*1024**2:raise ValueError()
 if path.suffix.lower()=='.txt':
  if n!=1 or path.stat().st_size>1000000:raise ValueError()
  return dict(text=path.read_text(encoding="utf-8-sig"),method="text",pages=1)
 with pymupdf.open(path) as d:
  if d.needs_pass or n<1 or n>len(d):raise ValueError()
  p=d[n-1]
  s=unicodedata.normalize("NFKC",p.get_text()).strip()
  if not args.get('force') and len(re.findall('[آ-یa-zA-Z]',s))>44:return dict(text=s,method="pdf",pages=len(d))
  import tesserocr
  scale=min(1550/max(1,p.rect.width),2300/max(1,p.rect.height))
  pix=p.get_pixmap(matrix=pymupdf.Matrix(scale,scale),colorspace=pymupdf.csGRAY,alpha=False)
  with tesserocr.PyTessBaseAPI(path=str(BASE/'tessdata'),lang='fas+eng') as a:
   a.SetImageBytes(pix.samples,pix.width,pix.height,1,pix.stride)
   return dict(text=a.GetUTF8Text().strip(),method='ocr',pages=len(d),confidence=a.MeanTextConf())
if __name__=='__main__':
 try:
  result=extract(json.loads(sys.stdin.buffer.read().decode('utf8')))
  if not result['text'] or len(result['text'])>10000:raise ValueError()
  print(json.dumps(result,ensure_ascii=True))
 except Exception:
  print(json.dumps({'error':'صفحه پیدا نشد یا متن قابل استخراج نیست. شماره صفحه و فایل را بررسی یا متن را دستی وارد کنید.'},ensure_ascii=True))