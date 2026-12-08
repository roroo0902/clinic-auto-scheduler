// Rebuild the deployed v68 file from the unmodified v67 clasp export.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const [source, output] = process.argv.slice(2);
if (!source || !output) throw Error('Usage: node scripts/merge-wheel-back-v68.mjs <v67-source> <new-output>');
const digest = text => createHash('sha256').update(text).digest('hex');
let code = fs.readFileSync(source, 'utf8');
if (digest(code) !== '2d37a580056816c9a571b8b2676431525feb67e9cc3f3570c149a653f0ae9f07') throw Error('Expected the original v67 export');
const edits = [
  ["run.onclick=()=>{panel.close();launch.click();}", "run.onclick=()=>{panel.close();launch.click();const form=document.getElementById('auto-schedule');if(form.open){form.returnToMenu=()=>b.click();form.querySelector('.page-back-context').textContent='返回啟動命運之輪';}}"],
  ["if(!monthChosen){const month=initialAutoMonth();", "dialog.returnToMenu=null;dialog.querySelector('.page-back-context').textContent='返回首頁';if(!monthChosen){const month=initialAutoMonth();"],
  ["   close.click();\\n  },label);", "   const returnToMenu=id==='auto-schedule'&&dialog.returnToMenu;close.click();if(returnToMenu&&!dialog.open)returnToMenu();\\n  },label);"]
];
for (const [before, after] of edits) {
  if (code.split(before).length !== 2) throw Error('Expected one matching navigation handler');
  code = code.replace(before, () => after);
}
if (digest(code) !== '44835e4ead258cd03495e0ee9adf7715975981689065ac7c5e476696510e8cab') throw Error('Output differs from deployed v68');
fs.writeFileSync(output, code, { flag: 'wx' });
