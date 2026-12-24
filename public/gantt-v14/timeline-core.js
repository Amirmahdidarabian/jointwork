/* Calendar-aligned viewport geometry. Header intervals are independent of pan position. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'));
 else root.JointworkTimeline=factory({DAY,day,parts,dateStr,fa});
})(globalThis,function(E){
 'use strict';
 const {DAY,parts,dateStr,day}=E,fa=E.fa||((s)=>String(s).replace(/\d/g,c=>'۰۱۲۳۴۵۶۷۸۹'[c]));
 const mod=(a,b)=>((a%b)+b)%b,week=['یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه','شنبه'];
 const dow=d=>mod(d+4,7),monthStart=(d,g)=>d-(parts(d*DAY,g).d-1);
 function nextMonth(d,g){let s=monthStart(d,g);for(let n=28;n<=31;n++)if(parts((s+n)*DAY,g).d===1)return s+n;throw Error('Invalid calendar month')}
 function yearStart(d,g){let s=monthStart(d,g);while(parts(s*DAY,g).m!==1)s=monthStart(s-1,g);return s}
 function nextYear(d,g){let s=yearStart(d,g);for(let i=0;i<12;i++)s=nextMonth(s,g);return s}
 function geometry({width,minStart,maxFinish,zoom,small}){
  let start=day(minStart),fit=Math.max(10,day(maxFinish)-start+6);
  const preferred=[fit,small?62:150,small?20:Math.max(14,Math.min(77,Math.round(width/14/7)*7)),small?6:Math.max(5,Math.floor(width/48)),small?1:3];
  const counts=[fit];for(let i=1;i<preferred.length;i++)counts.push(Math.min(preferred[i],counts[i-1]/1.5));
  let count=counts[zoom];

  // Never reuse a weekly grid origin as a date label; it only positions the view.
  let base=(zoom===0?start-2:zoom===1||zoom===2?start-mod(start+5,7)-2:start)*DAY;
  return {base,count,scale:Math.max(1,width)/count};
 }
 function anchoredShift(start,oldScale,newBase,newScale,x){return (start-newBase)/DAY+x/oldScale-x/newScale}
 function axis({start,width,scale,zoom,g=false,today}){
  const first=start/DAY,last=first+width/scale,td=Number.isFinite(today)?day(today):NaN;
  const hourly=zoom===4,coarse=!hourly&&scale<3,unit=hourly?'hour':coarse?'month':zoom===3||scale>=33?'day':'week';
  const step=scale>=8?7:14,upper=[],lower=[];
  function cell(a,b,label,title,arr){
   const l=Math.max(a,first),r=Math.min(b,last);if(r-l<1e-8)return;
   arr.push({a,b,x:(l-first)*scale,w:(r-l)*scale,label,title,today:td>=a&&td<b});
  }
  function title(a,b){return dateStr(a*DAY,g)+(b-a>1?' تا '+dateStr((b-1)*DAY,g):'')}
  for(let d=Math.floor(first);d<last;){
   let u=parts(d*DAY,g),a=hourly?d:coarse?yearStart(d,g):monthStart(d,g),b=hourly?a+1:coarse?nextYear(d,g):nextMonth(d,g);
   let label=hourly?week[dow(a)]+' '+fa(u.d)+' '+u.name+' '+fa(u.y):coarse?fa(u.y):u.name+' '+fa(u.y);
   cell(a,b,label,title(a,b),upper);d=b;
  }
  if(hourly){
   let hours=scale>=450?2:scale>=240?4:6;
   for(let d=Math.floor(first);d<last;d++)for(let h=0;h<24;h+=hours){
    let a=d+h/24,b=d+(h+hours)/24;
    cell(a,b,fa(String(h).padStart(2,'0'))+':۰۰',dateStr(d*DAY,g)+' · '+fa(h)+':۰۰',lower);
   }
  }else for(let d=Math.floor(first);d<last;){
   let u=parts(d*DAY,g),ms=monthStart(d,g),me=nextMonth(d,g),a,b;
   if(unit==='month'){a=ms;b=me}
   else if(unit==='day'){a=d;b=d+1}
   else {let w=d-mod(d+5,step);a=Math.max(w,ms);b=Math.min(w+step,me)}
   let v=parts(a*DAY,g),z=parts((b-1)*DAY,g);
   let label=unit==='month'?v.name:unit==='day'?fa(v.d):fa(v.d)+(a===b-1?'':' – '+fa(z.d));
   cell(a,b,label,title(a,b),lower);d=b;
  }
  return {upper,lower,unit,first,last};
 }
 // The wheel gesture is scoped to the chart; unmodified vertical scroll stays native.
 function wheelIntent(e,viewportHeight){
  if(e.ctrlKey||e.metaKey)return {kind:'native',delta:0};
  const factor=e.deltaMode===1?16:e.deltaMode===2?viewportHeight:1;
  if(e.altKey)return {kind:'zoom',delta:(e.deltaY||e.deltaX)*factor};
  if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return {kind:'pan',delta:(e.shiftKey?(e.deltaY||e.deltaX):e.deltaX)*factor};
  return {kind:'native',delta:0};
 }
 return {geometry,anchoredShift,axis,wheelIntent};
});
