import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext, Script } from 'node:vm';
import { mergePhone, addPhone, phoneSource } from '../scripts/merge-staff-phone.mjs';

const page=phoneSource();
const source=page.match(/<script>([\s\S]*?)<\/script>/)[1];
function phone(){
  const context={};
  runInNewContext(source.slice(source.indexOf('function phonePlan('),source.indexOf('// Mount')),context);
  return context;
}
const plain=x=>JSON.parse(JSON.stringify(x));
test('the phone view respects the available frame, including rotation and split windows',()=>{
  const p=phone();
  for(const [w,h,sw,sh,embedded,expected] of [
    [393,760,393,852,true,'inline'],[320,470,320,568,true,'inline'],
    [430,822,430,932,true,'inline'],[852,300,852,393,true,'inline'],
    [932,324,430,932,true,'inline'],[667,280,375,667,true,'inline'],
    [1024,768,1024,768,true,'classic'],[1290,680,1536,864,true,'classic'],
    [164,317,393,852,true,'open'],[235,360,375,667,true,'open'],
    [980,1896,393,852,true,'open'],[980,1760,375,667,true,'open'],
    [393,200,393,852,true,'inline'],[393,760,852,393,true,'inline'],
    [0,0,393,852,true,'inline'],
    [355,125,852,393,true,'open'],[164,317,393,852,false,'inline'],
    [410,680,1366,768,true,'inline'],[270,540,1024,768,true,'inline']
  ]) assert.equal(p.phonePlan(w,h,sw,sh,embedded),expected,[w,h,sw,sh].join('x'));
});
test('date selection uses clinic dates, follows month boundaries and keeps leap days',()=>{
  const p=phone();
  assert.equal(p.phoneStep('2026-12-31',1),'2027-01-01');
  assert.equal(p.phoneStep('2027-01-01',-1),'2026-12-31');
  assert.equal(p.phoneStep('2028-02-28',1),'2028-02-29');
  assert.equal(p.phoneMonth('2028-01-31',1),'2028-02-29');
  assert.equal(p.phoneMonth('2027-01-31',1),'2027-02-28');
  assert.equal(p.phoneMonth('2027-01-08',-1),'2026-12-08');
  assert.equal(p.phoneMonth('2026-12-27',1),'2027-01-27');
  assert.equal(p.phoneToday(new Date('2026-12-31T16:02:00Z')),'2027-01-01');
});
test('date labels distinguish missing leave from zero and do not use absences to rewrite shifts',()=>{
  const p=phone();
  assert.equal(p.phoneLeave(null,'partial'),'請假資料尚未取得');
  assert.equal(p.phoneLeave(null,'outside'),'不在請假同步範圍');
  assert.equal(p.phoneLeave([],'ok'),'無請假登記');
  assert.equal(p.phoneLeave([{name:'小甲',period:'整天'}],'ok'),'請假 1 人');
  assert.equal(p.phoneShift('ABC'),'早午晚');
  assert.equal(p.phoneShift('BC'),'午晚');
  assert.equal(p.phoneShift(''),'未排班');
  assert.deepEqual(plain(p.phoneHours('AC',{A:{minutes:240},C:{minutes:180}})),7);
  assert.equal(p.phoneHours('AB',{A:{minutes:240}}),null);
});
test('a short cross-site frame keeps the three choices on separate horizontal targets',()=>{
  assert.match(page,/\.launch\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(page,/\.launch button\{[^}]*min-height:clamp\(\d+px,\d+vh,\d+px\)/);
  assert.doesNotMatch(page,/clientY|screenY|touchstart|pointerdown/);
  const p=phone();
  assert.equal(p.phoneStatus('自動排班已確認｜AUTO-12345678-1234-1234-1234-123456789abc'),'自動排班已確認');
  assert.equal(p.phoneStatus('已確認｜需核對'),'已確認｜需核對');
  assert.equal(p.phoneStatus(null),'');
});
test('a mobile read has no writes, arbitrary navigation, storage, zoom lock or raw HTML injection',()=>{
  new Script(source);
  assert.match(page,/getScheduleForDisplay/);
  assert.match(page,/getDailyStaffBoard/);
  assert.doesNotMatch(page,/maximum-scale|minimum-scale|user-scalable|devicePixelRatio|transform:\s*scale|(?:^|[;{])zoom:|\.innerHTML|document\.write|localStorage|sessionStorage|postMessage|fetch\(|saveSchedule|\.gsheet|\.setXFrameOptionsMode|<script src/i);
  assert.match(page,/text-size-adjust:\s*100%/);
  assert.match(page,/repeat\(7,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(page,/safe-area-inset-bottom/);
  assert.match(page,/min-height:\s*44px/);
  assert.match(page,/opener\s*=\s*null/);
});
test('phone build preserves the manager portal and protects against merging over newer scripts',()=>{
  const demo='<html><body><main>existing</main></body></html>';
  const combined=addPhone(demo,'menu');
  assert.ok(combined.includes('<main>existing</main>'));
  assert.ok(combined.includes('data-entry="menu"'));
  const daily=addPhone('<html><body><script>\nload(null);\n</script></body></html>','daily');
  assert.ok(daily.includes('data-entry="daily"'));
  assert.match(daily,/if \(!document\.getElementById\("staff-phone-view"\)\) load\(null\);/);
  assert.throws(()=>addPhone(demo,'daily'));
  assert.throws(()=>addPhone(combined,'menu'));
  assert.throws(()=>addPhone(demo,'<script>'));
  assert.throws(()=>mergePhone('function doGet() {}'),/v82/);
});

// Run the reader against a minimal DOM and manually resolved RPCs. Desktop mode, login
// and the actual touchscreen are also verified separately before a release.
function readerFixture(){
  const requests=[],events={},docEvents={};
  class Node {
    constructor(tag='div',text=''){this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.style={};this.classList={add(){}};this.value=text}
    set textContent(v){this.value=String(v);this.children=[]}
    get textContent(){return this.value+this.children.map(c=>c.textContent||'').join(' ')}
    append(...nodes){this.children.push(...nodes)}
    replaceChildren(...nodes){this.value='';this.children=nodes}
    setAttribute(k,v){this.attrs[k]=v}
    scrollIntoView(){}
    attachShadow(){return shadow}
  }
  const ids=Object.fromEntries(['content','message','month','stamp','prev','next','now','refresh','back','sheet'].map(k=>[k,new Node()]));
  const tabs=['personal','all','daily'].map(view=>Object.assign(new Node('button'),{dataset:{view}}));
  const shadow={append(){},getElementById:k=>ids[k],querySelectorAll:()=>tabs};
  const window={addEventListener:(k,v)=>{events[k]=v},scrollTo(){},closed:false};
  const document={body:new Node('body'),querySelector:()=>null,createElement:tag=>new Node(tag),importNode:()=>new Node(),
    addEventListener:(k,v)=>{docEvents[k]=v},getElementById:()=>({dataset:{entry:'daily'}}),defaultView:window};
  window.document=document;
  const google={script:{get run(){
    const rpc={withFailureHandler(cb){this.fail=cb;return this},withSuccessHandler(cb){this.ok=cb;return this},
      getDailyStaffBoard(month){requests.push({month,view:'daily',ok:this.ok,fail:this.fail})},
      getScheduleForDisplay({month,view}){requests.push({month,view,ok:this.ok,fail:this.fail})}};
    return rpc;
  }}};
  const context={google,document,window,self:window,top:{},innerWidth:393,innerHeight:765,screen:{width:393,height:852},requestAnimationFrame:fn=>fn()};
  runInNewContext(source,context);
  return {requests,ids,tabs,events,context};
}
const reply=(request,days,more={})=>{
  const {month,view}=request;
  const cal={state:'ok',month,today:month+'-01',days:Array.from({length:31},()=>days)};
  request.ok({month,view,...(view==='daily'?{calendar:cal,shifts:[]}:{calendarLeave:cal,canEdit:false,employees:[]}),...more});
};
test('the last selected view wins when responses arrive in reverse order',()=>{
  const {requests,ids,tabs,events,context}=readerFixture();
  assert.equal(requests.length,1);
  tabs[0].onclick();
  tabs[1].onclick();
  assert.deepEqual(requests.map(r=>r.view),['daily','personal','all']);
  reply(requests[2],[{name:'小甲',period:'午診'}]);
  reply(requests[0],[]);
  requests[1].fail();
  assert.ok(ids.message.hidden);
  assert.match(ids.content.textContent,/小甲.*午診/);
  assert.match(ids.content.textContent,/本月班表尚未提供/);
  assert.doesNotMatch(ids.content.textContent,/無請假登記/);
  context.innerWidth=852;context.innerHeight=305;
  events.resize();
  assert.equal(requests.length,3);
  assert.equal(tabs[1].attrs['aria-pressed'],'true');
});
test('failed or invalid reads discard the prior roster and never render a manager response',()=>{
  const {requests,ids,tabs}=readerFixture();
  reply(requests[0],[{name:'小甲',period:'整天'}]);
  assert.match(ids.content.textContent,/小甲/);
  ids.refresh.onclick();
  assert.equal(ids.content.textContent,'');
  requests[1].fail({message:'Internal failure'});
  assert.equal(ids.message.hidden,false);
  assert.doesNotMatch(ids.message.textContent,/Internal failure/);
  tabs[0].onclick();
  reply(requests[2],[],{canEdit:true,employees:[{name:'管理測試'}]});
  assert.equal(ids.message.hidden,false);
  assert.equal(ids.content.textContent,'');
  tabs[1].onclick();
  reply(requests[3],null);
  assert.match(ids.content.textContent,/請假資料尚未取得/);
  assert.doesNotMatch(ids.content.textContent,/無請假登記/);
});
test('staff links keep a device-width viewport, allow pinch zoom and load the same protected deployment',()=>{
  const [home,today]=['staff.html','today/index.html'].map(file=>readFileSync(new URL('../docs/'+file,import.meta.url),'utf8'));
  for(const html of [home,today]){
    assert.match(html,/width=device-width,initial-scale=1,viewport-fit=cover/);
    assert.doesNotMatch(html,/maximum-scale|user-scalable|localStorage|sessionStorage/);
    assert.match(html,/safe-area-inset-left/);
  }
  const base=home.match(/href="(https:\/\/script.google.com\/macros\/s\/[^"]+\/exec)"/)[1];
  assert.ok(today.includes('href="'+base+'?view=staff"'));
});
