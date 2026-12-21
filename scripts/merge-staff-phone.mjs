// Apply the phone reader to the verified release without exporting any private configuration.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';

const digest=s=>createHash('sha256').update(s).digest('hex');
const normalize=s=>s.replace(/\r\n/g,'\n');
const expected='2bcc981f548a1cd2de75303848f65376343a6e6ed478029f131a1de172e74a37';
function once(s,key,value){
  if(s.split(key).length!==2)throw Error('Unexpected number of hooks for '+key.slice(0,65));
  return s.replace(key,()=>value);
}
export function phoneSource(){
  const html=normalize(readFileSync(new URL('../gas/StaffPhone.html',import.meta.url),'utf8'));
  const body=html.match(/<script>([\s\S]*?)<\/script>/);
  if(!body)throw Error('Missing phone reader');
  new Script(body[1]);
  return html;
}
// This private function is also installed in the bound project. It uses no extra services.
function staffPhonePage_(html,entry,fragment){
  if(!['menu','daily'].includes(entry)||html.includes('id="staff-phone"'))throw Error('Invalid phone injection');
  const source=fragment.replace('__STAFF_ENTRY__',entry);
  if(entry==='daily'){
    // The original desktop board stays dormant when the mobile view owns the request.
    const end='\nload(null);\n</script>';
    return html.replace(end,()=>'\n</script>\n'+source+
      '\n<script>if (!document.getElementById("staff-phone-view")) load(null);</script>');
  }
  return html.replace('</body>',()=>source+'\n</body>');
}
export function addPhone(original,entry){
  const html=staffPhonePage_(original,entry,phoneSource());
  if(html.split('id="staff-phone"').length!==2||html.includes('__STAFF_ENTRY__'))throw Error('Missing mobile entry point');
  for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new Script(m[1]);
  return html;
}
export function mergePhone(exported){
  let src=normalize(exported);
  if(digest(src)!==expected)throw Error('Review changes first. An unmodified private v82 export is required.');
  const read=key=>JSON.parse(src.match(new RegExp('^const '+key+' = (.+);$','m'))[1]);
  const portal=read('PORTAL_HTML_'), board=read('STAFF_BOARD_HTML_');
  addPhone(portal,'menu');
  addPhone(board,'daily');
  // Only introduce the menu fragment after filtering administrator actions on the server.
  const entry="staffPortal_(PORTAL_HTML_)";
  src=once(src,entry,"staffPhonePage_("+entry+",'menu',STAFF_PHONE_HTML_)");
  src=once(src,'HtmlService.createHtmlOutput(STAFF_BOARD_HTML_)',
    "HtmlService.createHtmlOutput(member.role==='管理者'?STAFF_BOARD_HTML_:staffPhonePage_(STAFF_BOARD_HTML_,'daily',STAFF_PHONE_HTML_))");
  src+='\nconst STAFF_PHONE_HTML_ = '+JSON.stringify(phoneSource())+';\n'+normalize(staffPhonePage_.toString())+'\n';
  new Script(src);
  return src;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [,,input,output]=process.argv;
  if(!input||!output)throw Error('Provide private input and new output paths.');
  const src=mergePhone(readFileSync(input,'utf8'));
  writeFileSync(output,src,{flag:'wx'});
  console.log('Phone release',digest(src),src.length);
}
