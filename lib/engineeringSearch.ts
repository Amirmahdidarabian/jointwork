import { normalizePersianText, tokenizePersian } from './constructionRag';
import type { Hit } from './knowledge';

export type Excerpt = Hit & {
  first?: number;
  last?: number;
  top?: number;
  bottom?: number;
  uncertain?: boolean;
};

export type EngineeringResult = {
  items: Excerpt[];
  answer?: string;
  sourceId?: string;
  model?: string;
  message?: string;
  book: number;
};

const ordinals = [
  'اول','دوم','سوم','چهارم','پنجم','ششم','هفتم','هشتم','نهم','دهم','یازدهم','دوازدهم',
  'سیزدهم','چهاردهم','پانزدهم','شانزدهم','هفدهم','هجدهم','نوزدهم','بیستم',
  'بیست و یکم','بیست و دوم','بیست و سوم','بیست و چهارم'
];

export function parseQuestion(question: string) {
  const clean = normalizePersianText(question);
  const match = clean.match(/(?:^| )مبحث (?:شماره )?(\d+|[آ-ی]+(?: و [آ-ی]+)?)(?= |$)/);
  if (!match) return { book: 0, query: clean };
  let name = match[1];
  if (name.includes(' و ') && !name.startsWith('بیست و ')) name = name.split(' ')[0];
  const book = /^\d+$/.test(name) ? Number(name) : ordinals.indexOf(name) + 1;
  if (!book) return { book: 0, query: clean };
  const query = clean.replace(match[0].slice(0,match[0].indexOf(name)+name.length),' ').trim();
  return {book,query};
}

export function linesOf(hit:Excerpt) {
  return hit.text.split(/\n+/).filter(line=>line.trim()).slice(0,12);
}

// The model can select a consecutive line range, never rewrite the source.
export function citedAnswer(items: Excerpt[], choice: {source?: number; start?: number; end?: number}) {
  if (!Number.isInteger(choice?.source)) return;
  const item = items[Number(choice.source)-1];
  if (!item || item.kind==='pending') return;
  const lines=linesOf(item);
  const {start=0,end=0}=choice;
  if (!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end>lines.length) return;
  let answer=lines.slice(start-1,end).join(' ').trim();
  if (item.group===1) {
    // A selected OCR line may end before a unit, exception, or the end of the sentence.
    const stop=/[.؟!۔](?=\s|$)/g;
    let lastStop=0;
    for (const match of answer.matchAll(stop)) lastStop=match.index+1;
    if (lastStop>=12 && lastStop<answer.length) answer=answer.slice(0,lastStop);
    if (!lastStop) {
      for (const line of lines.slice(end)) {
        if (/^[۰-۹0-9]+[-–]/.test(line) || /^[۰-۹0-9]+$/.test(line)) break;
        const finish=line.search(stop);
        answer+=' '+(finish<0 ? line : line.slice(0,finish+1));
        if (finish>=0) break;
      }
    }
    if (!/[.؟!۔]$/.test(answer)) return;
  }
  if (answer.length<12) return;
  return {sourceId:item.id,answer};
}

export function exactClause(items:Excerpt[],query:string) {
  const match=query.match(/^(?:بند )?(\d+(?: \d+){2,})$/);
  if (!match) return;
  const forward=match[1];
  const reverse=forward.split(' ').reverse().join(' ');
  for (const item of items) {
    if (item.group!==1||item.method!=='ocr') continue;
    const index=linesOf(item).findIndex(line=>{
      const numbers=normalizePersianText(line).match(/^\d+(?: \d+)*/)?.[0];
      return numbers===forward || numbers===reverse;
    });
    if (index!==-1) return citedAnswer([item],{source:1,start:index+1,end:index+1});
  }
}

export function mergeResults(query:string, regulations:Excerpt[], others:Excerpt[]) {
  const words = [...new Set(tokenizePersian(query))];
  const weight = (hit:Excerpt, rank:number) => {
    const body = normalizePersianText(hit.title+' '+hit.text);
    const matches = words.filter(w=>body.includes(w)).length;
    const inTitle=words.filter(w=>normalizePersianText(hit.title).includes(w)).length;
    return matches + inTitle + (hit.group===1?0.25:0) - rank*0.12;
  };
  return [regulations,others].flatMap(list=>list.map((hit,i)=>({hit,score:weight(hit,i)})))
    .sort((a,b)=>b.score-a.score).slice(0,10).map(row=>row.hit);
}