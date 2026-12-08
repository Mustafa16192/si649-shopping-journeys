import {build} from 'esbuild';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';

const output = await build({
  entryPoints:['src.jsx'], bundle:true, minify:true, treeShaking:true,
  target:'es2020', define:{'process.env.NODE_ENV':'"production"'},
  loader:{'.css':'text'}, outfile:'../assets/viz-controls.js',
  legalComments:'inline', metafile:true,
  banner:{js:'/*! Third-party notices: ../viz-controls/THIRD-PARTY-NOTICES.txt */'}
});
const packages = new Map();
for (const [input, usage] of Object.entries(Object.values(output.metafile.outputs)[0].inputs)) {
  if (!usage.bytesInOutput) continue;
  if (!input.includes('node_modules/')) continue;
  let dir = dirname(resolve(input));
  while (dir !== dirname(dir)) {
    try {
      const meta = JSON.parse(await readFile(dir+'/package.json','utf8'));
      if (meta.name && meta.version) {packages.set(meta.name+'@'+meta.version,dir); break;}
    } catch(e) {if (e.code !== 'ENOENT') throw e;}
    dir = dirname(dir);
  }
}
const notices = [];
for (const [name,dir] of [...packages].sort(([a],[b])=>a.localeCompare(b))) {
  const files = (await readdir(dir)).filter(file => /^(licen[sc]e|copying|notice)([.-].*)?$/i.test(file)).sort();
  if (!files.length && name === '@ant-design/icons-svg@4.6.0') {
    notices.push(name+'\n'+(await readFile('licenses/ant-design-icons-svg.txt','utf8')).trim());
    continue;
  }
  if (!files.length) throw Error('No license found for '+name);
  notices.push(name+'\n'+(await Promise.all(files.map(file=>readFile(dir+'/'+file,'utf8')))).join('\n').trim());
}
await writeFile('THIRD-PARTY-NOTICES.txt',notices.join('\n\n----------------------------------------\n\n')+'\n');
