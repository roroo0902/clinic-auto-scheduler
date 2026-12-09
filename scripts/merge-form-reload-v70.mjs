// Rebuild from the v69 production export. Keep the private deployment source local.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const [source, output] = process.argv.slice(2);
if (!source || !output) throw Error('Expected v69 source and a new output path');
const base = fs.readFileSync(source, 'utf8');
if (createHash('sha256').update(base).digest('hex') !== '2524f9600399cc7da9d56d5580d87ef6c14e666caca4e539c289a74bfcef2012') throw Error('Expected the v69 export');
const before = "const gen=++formGeneration;formBusy=true;formStatus('正在確認登入權限並讀取現有資料…');";
const after = before.replace('formStatus(', 'formBody.replaceChildren();formStatus(');
if (base.split(before).length !== 2) throw Error('Unexpected form loader');
let updated = base.replace(before, after);
function replaceOnce(oldText, newText) {
  if (updated.split(oldText).length !== 2) throw Error('Unrecognized statistics implementation: ' + oldText);
  updated = updated.replace(oldText, () => newText);
}
replaceOnce("if(input?.inputHash&&input.inputHash!==r.inputHash)throw Error('資料已改變，請重新計算');",
  "if(input?.inputHash&&input.inputHash!==r.inputHash){if(input.reportPrewriteStatus===true)return {status:'STALE_BEFORE_WRITE',month:r.month};throw Error('資料已改變，請重新計算');}");
replaceOnce("const input=provisional?{token:draft.token,confirmed:true}:{month:report.month,inputHash:report.inputHash};",
  "const input=provisional?{token:draft.token,confirmed:true}:{month:report.month,inputHash:report.inputHash,reportPrewriteStatus:true};");
replaceOnce("const r=await rpc(method,input);\\n  if(provisional?",
  "const r=await rpc(method,input);\\n  if(!provisional&&r?.status==='STALE_BEFORE_WRITE'&&r.month===savedMonth){writeMessage(label+'未保存：資料已變更。請重新計算後再保存。');return;}\\n  if(provisional?");
fs.writeFileSync(output, updated, { flag: 'wx' });
