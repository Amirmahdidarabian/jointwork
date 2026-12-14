"""Search the national regulations, preserving the PDF page and the OCR line coordinates."""
from pathlib import Path
import base64
import hashlib
import json
import re
import sqlite3
import sys
import unicodedata

BASE = Path(__file__).resolve().parent
ROOT = BASE.parent
sys.path.insert(0, str(BASE))
from search import norm

def normalize(text):
    text = unicodedata.normalize("NFKC", text).replace("‌", " ")
    text = text.replace("پارکینگ", "توقفگاه").replace("راه پله", "پلکان").replace("راهپله","پلکان")
    text = text.replace('آسانسور','اسانسور')
    return norm(text)

def books():
    return {s["id"]: s for s in json.loads((ROOT / "sources.json").read_text("utf8")) if s["group"] == 1}

def build():
    catalog = books()
    dest = BASE / "regulations.next"
    db = sqlite3.connect(dest)
    db.executescript("""
        DROP TABLE IF EXISTS pages;
        DROP TABLE IF EXISTS spans;
        DROP TABLE IF EXISTS words;
        CREATE TABLE pages(doc TEXT, page INTEGER, data TEXT, PRIMARY KEY(doc,page));
        CREATE TABLE spans(id INTEGER PRIMARY KEY,doc TEXT,page INTEGER,first INTEGER,last INTEGER,body TEXT);
        CREATE VIRTUAL TABLE words USING fts5(body);
    """)
    report = []
    with (ROOT / 'regulations.jsonl').open(encoding='utf8') as records:
        for code, book in sorted(catalog.items()):
            assert hashlib.sha256((ROOT / book["path"]).read_bytes()).hexdigest() == book["sha256"]
            info = dict(doc=code, pages=book["pages"], lines=0, noText=[], lowConfidence=[], nativeOnly=[])
            for i in range(1, book["pages"]+1):
                data=json.loads(next(records))
                assert data["hash"] == book["sha256"] and data["page"] == i and data["doc"] == code
                lines=data["lines"]
                if lines and all(row[2] is None for row in lines):
                    info["nativeOnly"].append(i)
                if not lines:
                    info["noText"].append(i)
                if any(row[1] is not None and row[1]<60 for row in lines):
                    info["lowConfidence"].append(i)
                info["lines"]+=len(lines)
                payload=json.dumps(data,ensure_ascii=False)

                db.execute("INSERT INTO pages VALUES(?,?,?)",(code,i,payload))
                for start in range(0,len(lines),4):
                    end=min(len(lines),start+7)
                    body='\n'.join(line[0] for line in lines[start:end])
                    row=db.execute('INSERT INTO spans(doc,page,first,last,body) VALUES(?,?,?,?,?)',(code,i,start,end,body))
                    db.execute('INSERT INTO words(rowid,body) VALUES(?,?)',(row.lastrowid,normalize(body)))
                    if end==len(lines):break
                # Preserve the embedded PDF text as a second search path for words missed by OCR.
                raw=data["raw"].strip()
                if raw and any(line[2] for line in lines):
                    for offset in range(0,len(raw),500):
                        block=raw[offset:offset+700]
                        row=db.execute('INSERT INTO spans(doc,page,first,last,body) VALUES(?,?,?,?,?)',(code,i,-1,-1,block))
                        db.execute('INSERT INTO words(rowid,body) VALUES(?,?)',(row.lastrowid,normalize(block)))
                        if offset+700>=len(raw):break
            report.append(info)
        assert not next(records,None)
    assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
    assert db.execute('SELECT count(*) FROM pages').fetchone()[0]==sum(r['pages'] for r in report)
    db.commit()
    db.close()
    dest.replace(BASE/'regulations.sqlite')

    (ROOT/'regulations-coverage.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),'utf8')
    for section in [list(filter(lambda r:len(r['doc'])==3 and r['doc']!='R24',report)),report]:
        print(len(section),sum(r['pages'] for r in section),sum(r['lines'] for r in section),sum(len(r['noText']) for r in section),sum(len(r['lowConfidence']) for r in section))

def preview(args):
    sys.path.insert(0,str(BASE/'native'))
    import pymupdf
    src=books()[args['doc']]
    with pymupdf.open(ROOT/src['path']) as doc:
        page=doc[args['page']-1]
        rect=page.rect
        top,bottom=args['top'],args['bottom']
        crop=pymupdf.Rect(rect.x0,rect.y0+rect.height*top,rect.x1,rect.y0+rect.height*bottom)
        scale=min(1440/rect.width,2150/crop.height)
        pix=page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),clip=crop,alpha=False)
        return {'jpeg':base64.b64encode(pix.tobytes('jpeg',jpg_quality=84)).decode('ascii')}

def lookup(args):
    catalog=books()
    scope=args.get('book',0)
    allowed=[c for c in catalog if (not scope or c.split('-')[0]==f'R{scope:02}') and c not in args.get('disabled',[])]
    empty={'items':[]}
    if not allowed:return empty
    query=normalize(args['q'])
    stop=set(normalize('در و با برای از به یا یک هر چند چندتا چه حد است هست باید باشد مقدار چیست چقدر چطور چگونه کدام آیا دارد را طبق بر اساس مبحث شماره بند ساختمان ساختمانی ملی مقررات ایران مورد نیاز می شود ها های این آن لطفا بگو توضیح بده درباره ضوابط الزامات ضابطه نحوه اندازه مجاز متر سانتی میلی تعیین کنند کنم شرایط').split())
    sequence=[t for t in query.split() if t not in stop and (len(t)>1 or t.isdigit())][:20]
    if not sequence:
        sequence=[t for t in query.split() if len(t)>=4 and t not in ('چیست','چقدر','چگونه')]
    clause=len(sequence)>=3 and all(t.isdigit() for t in sequence)
    terms=list(dict.fromkeys(sequence))
    if not terms:return empty
    db=sqlite3.connect((BASE/'regulations.sqlite').as_uri()+'?mode=ro',uri=True)
    pattern=' OR '.join('"'+t+'"'+('*' if len(t)>=4 and not t.isdigit() else '') for t in terms)
    if clause:
        pattern=' OR '.join('"'+ ' '.join(seq) +'"' for seq in [sequence,sequence[::-1]])
    sql="""SELECT s.doc,s.page,s.first,s.last,s.body,bm25(words) FROM words JOIN spans s ON words.rowid=s.id
          WHERE words MATCH ? AND s.doc IN ("""+','.join('?' for _ in allowed)+') ORDER BY 6 LIMIT 300'
    candidates=[]
    for doc,page,start,end,body,bm in db.execute(sql,[pattern]+allowed):
        clean=normalize(body)
        words=clean.split()
        hits=sum(any(w==t or (len(t)>=4 and w.startswith(t)) for w in words) for t in terms)
        if hits<max(1,len(terms)*0.45):continue
        if any(t.isdigit() and t not in words for t in terms):continue
        if clause and not any((' '+' '.join(seq)+' ') in (' '+clean+' ') for seq in [sequence,sequence[::-1]]):continue
        score=-bm+12*hits/len(terms)+4*(' '.join(terms) in clean)
        if clause and int(doc[1:3])==int(sequence[0]):score+=10
        if len(words)<12 or body.count('...')>2:score-=6
        if 'اصلاحیه' in catalog[doc]['title']:score+=2
        if any(' '.join(terms) in normalize(line) for line in body.splitlines()):score+=4
        if 'حداقل' in terms and ('کمتر' in words or 'حداقل' in words):score+=2
        if start<0:
            if hits<len(terms):continue
            score-=100
        candidates.append((score,doc,page,start,end,body))
    candidates.sort(reverse=True)
    if scope and candidates:
        main=next((x for x in candidates if '-' not in x[1]),None)
        if main and main not in candidates[:4]:
            candidates.remove(main)
            candidates.insert(3,main)
    items=[]
    seen=set()
    for score,code,page,start,end,body in candidates:
        if (code,page) in seen:continue
        seen.add((code,page))
        data=json.loads(db.execute('SELECT data FROM pages WHERE doc=? AND page=?',(code,page)).fetchone()[0])
        if data['hash']!=catalog[code]['sha256']:continue
        lines=data['lines'][start:end] if start>=0 else []
        coords=[line[2] for line in lines if line[2]]
        height=data['size'][1]
        top=max(0,min(c[1] for c in coords)/height-0.032) if coords else 0
        bottom=min(1,max(c[3] for c in coords)/height+0.032) if coords else 1
        items.append(dict(id=f'{code}-{page}-L{start+1}',group=1,kind='document',doc=code,page=page,
                          title=catalog[code]['title'],source=code,text=body,first=start+1,last=end,top=top,bottom=bottom,
                          method='ocr' if coords else 'pdf',uncertain=not lines or any(line[1] is None or line[1]<60 for line in lines)))
        if len(items)>=10:break
    db.close()
    return {'items':items}

if __name__=='__main__':
    if '--build' in sys.argv:
        build()
    else:
        request=json.load(sys.stdin.buffer)
        print(json.dumps(preview(request) if 'doc' in request else lookup(request)))
