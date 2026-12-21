// Merge only the calendar read and display hooks into the existing production export.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const sourceFile = name => readFileSync(new URL('../gas/'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const normalize = s => s.replace(/\r\n/g,'\n');
const hash = s => createHash('sha256').update(s).digest('hex');
const portalUrl='https://script.google.com/macros/s/AKfycbyuwmhkBqs1A6kk5IkPx0cdso_2eBdrxjyNHzD22ho9cI06mYZMDDbxvyP7iDsMaOmT/exec';
const dailyUrl='https://docs.google.com/spreadsheets/d/1rVYcsYj4gTM4g4AmmZOKsmQVZjeX7e0uI4TCIFPqpiI/edit#gid=1706720696';
function replaceOne(s, hook, replacement) {
  if (s.split(hook).length!==2) throw Error('Expected one hook: '+hook.slice(0,90));
  return s.replace(hook,()=>replacement);
}
function checkScripts(html) {
  const blocks=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!blocks.length) throw Error('Missing scripts');
  for (const match of blocks) new Script(match[1]);
}
export function staffBoardHtml() {
  const src=sourceFile('StaffBoard.html');
  const html=replaceOne(replaceOne(src,'__PORTAL_URL__',portalUrl),'__DAILY_SHEET_URL__',dailyUrl);
  checkScripts(html);
  return html;
}
export function integratePortal(html) {
  const defaults="const rosterMonthValue=rosterGet('schedule-month');";
  const hooks=[
    ["r.getSchedule(arg);","r.getScheduleForDisplay(arg);"],
    [defaults,defaults+"\nrosterMonthValue.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()).slice(0,7);\nrosterMonthButton.textContent=scheduleMonthLabel(rosterMonthValue.value)+' ▾';"],
    [" rosterPaint(data);"," rosterPaint(data);\n staffLeavePaint(data);"],
    [" panel.querySelectorAll('p')[1].remove();"," panel.querySelectorAll('p')[1].remove();\n staffLeaveDetail(data,i,panel);"],
    ["  prev.disabled=i===0;next.disabled=i===data.dayCount-1;","  prev.disabled=i===0;next.disabled=i===data.dayCount-1;\n  staffLeaveSelect(data,i);"],
    ['個人月曆、班別與工時</small>','個人月曆、每日請假與工時</small>'],
    ["'全體員工月班表與班別登錄':'全員月班表與單日查詢（唯讀）'","'全員班表、請假與班別登錄':'全員班表與每日請假（唯讀）'"],
    ['</body>',sourceFile('StaffLeave.html')+'\n</body>']
  ];
  for (const [from,to] of hooks) html=replaceOne(html,from,to);
  checkScripts(html);
  return html;
}
export function merge(source) {
  source=normalize(source);
  if (hash(source)!=='12b86273e86e2acf09bf8927bfd9bcc3ca2b9e9d63dd21c00295aba8ea2d8120') {
    throw Error('This merge requires the unchanged private v81 export. Review newer changes before proceeding.');
  }
  const match=/^const PORTAL_HTML_ = (.+);$/m.exec(source);
  if (!match) throw Error('Missing embedded portal');
  const portal=integratePortal(JSON.parse(match[1]));
  source=replaceOne(source,match[0],'const PORTAL_HTML_ = '+JSON.stringify(portal)+';');
  const auth='function doGet() {\n  try {\n    const member=requireMember_();';
  const board="    if (event?.parameter?.view==='staff') return HtmlService.createHtmlOutput(STAFF_BOARD_HTML_).setTitle('員工班表｜瑞恩中醫診所').addMetaTag('viewport','width=device-width, initial-scale=1, viewport-fit=cover');";
  source=replaceOne(source, auth, auth.replace('doGet()', 'doGet(event)')+'\n'+board);
  source=replaceOne(source,'點日期可看班別、時段和工時。','點日期可看班別、時段、工時與當天請假名單。');
  source=replaceOne(source,'選日期查看當天全員班別，按「看整月」返回月班表。','選日期查看全員班別與請假名單。請假每小時同步本月與下月，原排班保留請假者。');
  source+='\n'+sourceFile('StaffCalendar.gs')+'\nconst STAFF_BOARD_HTML_ = '+JSON.stringify(staffBoardHtml())+';\n';
  new Script(source);
  return source;
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [, , input, output]=process.argv;
  if (!input || !output) throw Error('Specify the private v81 export and a new private output path.');
  const result=merge(readFileSync(input,'utf8'));
  writeFileSync(output,result,{flag:'wx'});
  console.log('Verified staff release',hash(result),result.length);
}
