import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { merge, staffBoardHtml } from '../scripts/merge-staff-calendar.mjs';

const gs=readFileSync(new URL('../gas/StaffCalendar.gs',import.meta.url),'utf8');
const header=[['日期','請假人員與時段'],['更新','2026/12/21 12:06']];
const weekdays=Array.from({length:31},(_,i)=>'日一二三四五六'[(i+2)%7]);
const clock='2026-12-21 12:20';
function fixture({rows=header,deny=false,outage=false,empty=false}={}) {
  const accesses=[];
  const context={
    Utilities:{formatDate:(_,zone)=>{assert.equal(zone,'Asia/Taipei');return clock}},
    Sheets:{Spreadsheets:{Values:{get:(id,range,options)=>{
      accesses.push(range);
      assert.equal(range,"'每日班表'!A1:B64");
      assert.equal(options.valueRenderOption,'FORMATTED_VALUE');
      if(outage) throw Error('private upstream error');
      return {values:rows};
    }}}},
    getSchedule(input) {
      if(deny) throw Error('revoked');
      const employees=empty?[]:['示範甲','測試乙'].map((name,i)=>({
        name,id:'internal'+i,approvedLeave:['private'],status:'private',hours:88,
        dayLocks:[{fingerprint:'private'}],days:weekdays.map((_,n)=>i?'B':n===20?'AC':'')
      }));
      return {month:input.month,weekdays,employees,canEdit:true,view:input.view,
        shiftTimes:{A:{span:'08–12'},B:{span:'14–18'},C:{span:'18–21'}}};
    }
  };
  runInNewContext(gs,context);
  return {context,accesses};
}
const asJSON=value=>JSON.parse(JSON.stringify(value));
test('deduplicates day/employee, orders periods, hides causes and extra text',()=>{
  const {context:f}=fixture();
  const entries=t=>asJSON(f.staffLeaveEntries_(t));
  assert.deepEqual(entries('小甲 晚診、午診\n小乙 部分時段\n小甲 早診、午診'),[
    {name:'小甲',period:'早診、午診、晚診'},{name:'小乙',period:'部分時段'}]);
  assert.deepEqual(entries('小甲 早診\n小甲 整天'),[{name:'小甲',period:'整天'}]);
  assert.deepEqual(entries('無登記'),[]);
  for (const text of ['',null,'小甲 病假 早診','小甲 早診、原因','小甲 17:00 離開','<img> 晚診','=1+1 早診','小甲 早診\n未知']) {
    assert.equal(entries(text),null);
  }
});
test('matches ISO dates, never row offsets, and reports incomplete or conflicting days',()=>{
  const {context:f}=fixture();
  const rows=[...header,['2027-01-21\n週四','小乙 整天'],['2026-12-21\n週一','小甲 午診'],
    ['2026-12-02\n週三','無登記'],['2026-12-03\n週四','小甲 晚診'],['2026-12-03\n週四','無登記'],
    ['2026-12-04\n週一','小乙 早診'],['2026-12-32','小乙 早診']];
  const r=f.staffCalendarRows_(rows,'2026-12',weekdays,clock);
  assert.equal(r.days.length,31);
  assert.equal(r.state,'partial');
  assert.equal(r.days[0],null);
  assert.deepEqual(asJSON(r.days[1]),[]);
  assert.equal(r.days[2],null);
  assert.equal(r.days[3],null);
  assert.deepEqual(asJSON(r.days[20]),[{name:'小甲',period:'午診'}]);
  assert.equal(r.updated,'2026-12-21 12:06');
  assert.equal(r.stale,false);
});
test('missing data is distinct from zero leave, including next year and expired snapshots',()=>{
  const {context:f}=fixture();
  const read=(rows,month='2026-12',now=clock)=>f.staffCalendarRows_(rows,month,weekdays,now);
  assert.equal(read([]).state,'unavailable');
  assert.equal(read(header,'2027-01').state,'unavailable');
  assert.equal(read(header,'2027-02').state,'outside');
  assert.equal(read(header,'2026-11').state,'outside');
  const all=[...header,...weekdays.map((w,i)=>['2026-12-'+String(i+1).padStart(2,'0')+'\n週'+w,'無登記'])];
  assert.equal(read(all).state,'ok');
  assert.ok(read(all).days.every(d=>Array.isArray(d)&&!d.length));
  assert.equal(read(all,'2026-12','2026-12-21 14:07').stale,true);
  assert.equal(read(all,'2026-12','2026-12-21 11:00').state,'unavailable');
  assert.equal(read([header[0],['更新','not a date'],...all.slice(2)]).state,'unavailable');
});
test('calendar is never read without a valid member, including the shortcut view',()=>{
  const {context:f,accesses}=fixture({deny:true});
  assert.throws(()=>f.getScheduleForDisplay({month:'2026-12',view:'personal'}),/revoked/);
  assert.throws(()=>f.getDailyStaffBoard(null),/revoked/);
  assert.equal(accesses.length,0);
});
test('invalid date parameters cannot request arbitrary sheet ranges',()=>{
  const {context:f,accesses}=fixture();
  for(const input of ['2026-00','2026-13','2026-9','2026-12-02',{},['2026-12'],'',true]){
    assert.throws(()=>f.getDailyStaffBoard(input),/有效的月份/);
  }
  assert.equal(accesses.length,0);
});
test('read-only board preserves shifts and returns no internal metadata or raw notes',()=>{
  const {context:f,accesses}=fixture({rows:[...header,['2026-12-21\n週一','範甲 整天']]});
  const board=asJSON(f.getDailyStaffBoard(null));
  assert.equal(board.month,'2026-12');
  assert.deepEqual(board.calendar.days[20],[{name:'範甲',period:'整天'}]);
  assert.deepEqual(board.shifts.map(s=>s.days[20]),[['範甲'],['試乙'],['範甲']]);
  assert.deepEqual(board.shifts[0].days[19],[]);
  assert.doesNotMatch(JSON.stringify(board),/internal|private|hours|canEdit|fingerprint|approvedLeave|@/);
  assert.equal(accesses.length,1);
});
test('calendar outage preserves intact personal shifts and never exposes the error',()=>{
  const {context:f}=fixture({outage:true});
  const view=f.getScheduleForDisplay({month:'2026-12',view:'personal'});
  assert.equal(view.view,'personal');
  assert.equal(view.employees[0].days[20],'AC');
  assert.equal(view.calendarLeave.state,'unavailable');
  assert.equal(view.calendarLeave.days[20],null);
  assert.doesNotMatch(JSON.stringify(view.calendarLeave),/private/);
});
test('leave is visible before a month has shifts',()=>{
  const {context:f}=fixture({empty:true,rows:[...header,['2026-12-05\n週六','小乙 早診']]});
  const result=f.getDailyStaffBoard('2026-12');
  assert.equal(result.shifts[0].days,null);
  assert.equal(result.calendar.days[4][0].name,'小乙');
});
test('board is self-contained, read-only, and merge refuses an unknown base',()=>{
  const template=staffBoardHtml();
  assert.match(template,/getDailyStaffBoard/);
  assert.doesNotMatch(template,/innerHTML|document\.write|localStorage|sessionStorage|__PORTAL_URL__|__DAILY_SHEET_URL__|saveSchedule|<script src/i);
  assert.throws(()=>merge('function doGet() {}'),/v81/);
});
