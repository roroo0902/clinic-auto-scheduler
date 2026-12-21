// Read the reduced daily calendar under the visiting member's Sheets permissions.
// Never request a Calendar grant or send event titles, leave categories or notes to clients.
const STAFF_CALENDAR_SHEET_ = '1rVYcsYj4gTM4g4AmmZOKsmQVZjeX7e0uI4TCIFPqpiI';
const STAFF_CALENDAR_ZONE_ = 'Asia/Taipei';

function staffClock_() {
  return Utilities.formatDate(new Date(), STAFF_CALENDAR_ZONE_, 'yyyy-MM-dd HH:mm');
}

// null = unavailable / invalid, [] = explicitly no recorded leave. Never guess from shifts.
function staffLeaveEntries_(text) {
  if (text === '無登記') return [];
  if (typeof text !== 'string' || !text.trim()) return null;
  const byName = new Map();
  const order = ['早診','午診','晚診','部分時段'];
  for (const line of text.trim().split(/\r?\n/)) {
    const hit = /^([\u3400-\u9fff]{1,4})[ \t　]+(.+)$/.exec(line.trim());
    if (!hit || /請假|病假|事假|特休|原因|備註/.test(hit[1])) return null;
    const name = hit[1];
    const parts = hit[2].split(/[、,，]/).map(s => s.trim());
    if (parts.some(s => s !== '整天' && !order.includes(s))) return null;
    if (!byName.has(name)) byName.set(name, new Set());
    for (const slot of parts) byName.get(name).add(slot);
  }
  return [...byName].map(([name, slots]) => ({
    name, period: slots.has('整天') ? '整天' : order.filter(slot => slots.has(slot)).join('、')
  }));
}

function staffCalendarRows_(rows, month, weekdays, now) {
  const days = Array(weekdays.length).fill(null);
  const unavailable = {month, today:now.slice(0,10), state:'unavailable', updated:'', stale:false, days};
  if (rows[0]?.[0] !== '日期' || rows[0]?.[1] !== '請假人員與時段' || rows[1]?.[0] !== '更新') return unavailable;
  const updated = String(rows[1][1] || '').trim().replace(/\//g,'-');
  if (!/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(updated)) return unavailable;
  const asUTC = s => Date.parse(s.replace(' ','T')+':00+08:00');
  const diff = asUTC(now) - asUTC(updated);
  if (!Number.isFinite(diff) || diff < -5*60000) return unavailable;
  if (new Date(asUTC(updated)+8*3600000).toISOString().slice(0,10)!==updated.slice(0,10)) return unavailable;
  const seen = new Set();
  for (const row of rows.slice(2)) {
    const date = /^(\d{4}-\d{2})-(\d{2})(?:\r?\n週([日一二三四五六]))?$/.exec(String(row[0] || '').trim());
    if (!date || date[1] !== month) continue;
    const index = Number(date[2])-1;
    if (index < 0 || index >= days.length) continue;
    if (seen.has(index) || (date[3] && date[3] !== weekdays[index])) days[index] = null;
    else days[index] = staffLeaveEntries_(row[1]);
    seen.add(index);
  }
  const next = new Date(Date.UTC(+now.slice(0,4), +now.slice(5,7), 1)).toISOString().slice(0,7);
  const outside = month !== now.slice(0,7) && month !== next;
  const state = !seen.size && outside ? 'outside' : days.every(d => d !== null) ? 'ok'
    : days.some(d => d !== null) ? 'partial' : 'unavailable';
  return {month,today:now.slice(0,10),state,updated,stale:diff > 2*60*60000,days};
}

function staffCalendarFor_(schedule, now) {
  let rows;
  try {
    const result = Sheets.Spreadsheets.Values.get(STAFF_CALENDAR_SHEET_, "'每日班表'!A1:B64", {valueRenderOption:'FORMATTED_VALUE'});
    rows = result.values || [];
  } catch (_) {
    // Calendar outages or missing reader access must not break the primary roster.
    rows = [];
  }
  return staffCalendarRows_(rows, schedule.month, schedule.weekdays, now);
}

// getSchedule revalidates the member, month and personal binding on every read.
// Keep the scheduling engine, locks and write verification independent of the calendar.
function getScheduleForDisplay(input) {
  const schedule = getSchedule(input);
  schedule.calendarLeave = staffCalendarFor_(schedule, staffClock_());
  return schedule;
}

// The dedicated staff page is read-only even when opened by a manager.
function getDailyStaffBoard(month) {
  const now = staffClock_();
  if (month != null && (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
    throw Error('請選擇有效的月份。');
  }
  const schedule = getSchedule({month:month || now.slice(0,7),view:'all'});
  const calendar = staffCalendarFor_(schedule, now);
  const given = schedule.employees.map(e => String(e.name).trim().replace(/^[\u3400-\u9fff](?=[\u3400-\u9fff]{1,3}$)/u,''));
  const labels = given.map((name,i) => given.indexOf(name) === given.lastIndexOf(name)
    ? name : String(schedule.employees[i].name));
  return {
    month:schedule.month, readAt:now, calendar,
    shifts:['A','B','C'].map(code => ({
      code, span:schedule.shiftTimes[code].span,
      days:schedule.employees.length ? schedule.weekdays.map((_,i) =>
        labels.filter((_,j) => schedule.employees[j].days[i].includes(code))) : null
    }))
  };
}
