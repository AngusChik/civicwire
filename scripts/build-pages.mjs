import {copyFile, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {buildPublicFeed, previousFeed} from '../lib/pages-feed.mjs';

const {values} = parseArgs({options:{
  'previous-file':{type:'string'},
  'archive-only':{type:'boolean', default:false},
}});
const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'public');
const destination = path.join(root, 'dist', 'pages');
const previous = values['previous-file']
  ? previousFeed(JSON.parse(await readFile(values['previous-file'], 'utf8')))
  : null;
const feed = await buildPublicFeed({previous, archiveOnly:values['archive-only']});

await mkdir(path.join(destination, 'data'), {recursive:true});
for (const entry of await readdir(source, {withFileTypes:true})) {
  if (!entry.isFile() || entry.name.startsWith('.') || entry.name === 'dashboard.html') continue;
  await copyFile(path.join(source, entry.name), path.join(destination, entry.name));
}
const dashboard = await readFile(path.join(source, 'dashboard.html'), 'utf8');
const page = dashboard.replace('<head>', '<head>\n  <meta name="civicwire-feed" content="./data/feed.json">');
if (page === dashboard) throw new Error('The dashboard is missing its document head.');
await Promise.all([
  writeFile(path.join(destination, 'index.html'), page),
  writeFile(path.join(destination, 'dashboard.html'), page),
  writeFile(path.join(destination, '.nojekyll'), ''),
  writeFile(path.join(destination, 'data', 'feed.json'), JSON.stringify(feed)),
]);
const reached = feed.health.filter(record => record.ok).length;
console.log(`Built GitHub Pages with ${feed.items.length} updates. ${reached}/${feed.sources.length} sources reached on their most recent checks.`);
