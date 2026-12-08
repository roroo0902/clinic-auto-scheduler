import fs from 'node:fs';
import { createHash } from 'node:crypto';
const [source, output] = process.argv.slice(2);
const hash = text => createHash('sha256').update(text).digest('hex');
const base = fs.readFileSync(source, 'utf8');
if (hash(base) !== '44835e4ead258cd03495e0ee9adf7715975981689065ac7c5e476696510e8cab') throw Error('Expected v68 export');
const result = base.replace("if(name!=='Schedule_W1初版')return previous(name);", "if(!['Schedule_W1初版','AssignmentLocks','排班鎖定設定'].includes(name))return previous(name);");
if (hash(result) !== '2524f9600399cc7da9d56d5580d87ef6c14e666caca4e539c289a74bfcef2012') throw Error('Unexpected v69 build');
fs.writeFileSync(output, result, { flag: 'wx' });
