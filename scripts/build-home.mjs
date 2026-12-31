import {readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, readdirSync} from 'node:fs';
import {publishAnatomy} from './anatomy-build.mjs';
import {publishFractures} from './anatomy-fractures.mjs';
import {verifyAnatomyRelease} from './anatomy-delivery.mjs';
import {publishLimbAtlas} from './lower-atlas.mjs';
import {atlasImageUrl,normalizeAtlasAssetBaseUrl,patellaImageName} from './atlas-assets.mjs';
import {writeErrorReporter} from './error-reporter.mjs';
import {fileURLToPath} from 'node:url';
import {compileClinicalSite} from './clinical-compiler.mjs';
import {compileEcg} from './ecg-compiler.mjs';
import {PUBLIC_FILES, PATELLA_CARDS, sourcePath} from './public-assets.mjs';
import {assertPublicResources} from './public-resources.mjs';
import {MODULES, SITE_BRAND} from '../config/site-modules.mjs';
import {renderWorkspaceNav, writeBuiltNavigation} from './navigation-build.mjs';
import {writeBuiltDepartmentPages} from './department-build.mjs';
import {assetDigest, writeAssetVersions} from './asset-versions.mjs';
import {writeDiseases} from './disease-pages.mjs';
import {writeSiteSearch} from './site-search-build.mjs';
import {copyPdfjsAssets, writePinyinRuntime} from './pdfjs-build.mjs';
import {RECORD_TEMPLATES_ENABLED} from '../config/record-templates.mjs';

// Keep homepage markup in index.html as the single source for both entry points.
export function buildHome(source) {
  const headEnd = source.indexOf('</head>');
  const start = source.indexOf('<div id="portalHome"');
  const end = source.indexOf('<div id="libraryShell"');
  if (headEnd < 0 || start < headEnd || end <= start) {
    throw new Error('Homepage sections missing from index.html');
  }
  const head = source.slice(0, headEnd)
    .replace(/<link rel="stylesheet"[^>]*>\n/g, '')
    .replace(/(<meta name="theme-color" content=")[^"]+/, '$1#f5f8f7');
  const portal = source.slice(start, end).trim().replace(/^(<div id="portalHome"[^>]*?) hidden/, '$1');
  const scripts = workspaceScripts('home');
  return `${head}<link rel="stylesheet" href="/personal-workstation.css?v=1">
</head>
<body>
<a class="ws-skip" href="#homeContent">跳到主要内容</a>
${portal}
${scripts}</body></html>
`;
}

function workspaceScripts(id) {
  if (id === 'materials') return '<script defer src="/materials-hub.js?v=1"></script>\n';
  if (id !== 'home' && id !== 'personal') return '';
  return '<!-- records-only --><script defer src="/library-personal.js?v=1"></script>\n'
    + '<script defer src="/workstation-cases.js?v=1"></script><!-- /records-only -->\n'
    + '<script defer src="/home.js?v=20261009-quality1"></script>\n';
}

function writeWorkspaceSections(directory, home, source, manifest) {
  const published = new Map();
  for (const {department, group} of manifest?.caseTemplates.items ?? []) {
    const dep = Object.entries(manifest.departments).find(([, entry]) => entry.name === department);
    published.set(department + '\0' + group, '/bl/' + dep[0] + '/' + encodeURIComponent(group));
  }
  if (manifest) writeFileSync(new URL('workstation-cases.js',directory),
    'window.HAJIMI_WORKSTATION_CASES=' + JSON.stringify(Object.fromEntries(published)) + ';\n');
  const sections = new Map([...source.matchAll(/<template id="([a-z]+)">([\s\S]*?)<\/template>/g)]
    .map(([, id, html]) => [id, html.trim()]));
  for (const {id, workspace} of MODULES.filter(module => module.workspace && module.id !== 'home')) {
    if (!sections.has(id)) throw new Error(`Missing workstation section: ${id}`);
    const html = renderWorkspaceNav(home
      .replace('<title>' + SITE_BRAND.name + '</title>', `<title>${workspace} · ${SITE_BRAND.name}</title>`)
      .replace(/(<main id="homeContent"[^>]*>)[\s\S]*?(  <footer class="ws-footer">)/,
        (_, main, footer) => main + '\n  ' + sections.get(id) + '\n' + footer)
      .replace(workspaceScripts('home'), workspaceScripts(id)), id);
    writeFileSync(new URL(id + '.html',directory), html);
  }
}

function writePausedLibrary(directory) {
  const fallback = readFileSync(new URL('404.html', directory), 'utf8')
    .replace('页面未找到 · 哈基米工作站', '病历模板暂时下架 · 哈基米工作站')
    .replace('<p class="duty-kicker">404 · 页面未找到</p>', '')
    .replace(/<h1>这个页面找不到了<\/h1><p>[^<]*<\/p>/,
      '<h1>病历模板暂时下架</h1><p>模板库正在调试，调试完成后重新开放。</p>');
  writeFileSync(new URL('library.html', directory), fallback);
  for (const file of readdirSync(directory).filter(file => file.endsWith('.html'))) {
    const url = new URL(file, directory);
    const html = readFileSync(url, 'utf8')
      .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-record-templates-paused>')
      .replace(/<!-- records-only -->[\s\S]*?<!-- \/records-only -->/g, '')
      .replace(/^[ \t]*<div class="site-header-right"><\/div>\n/gm, '');
    writeFileSync(url, html);
  }
}

function writeNoteCases(directory, manifest, publication) {
  const records=new Map(publication.published.map(({record,identity})=>[identity.legacyId,record]));
  const noteCases=manifest.caseTemplates.items.map(item=>{
    const chapters=item.chapterIds.map(id=>({id,title:records.get(id)?.short||records.get(id)?.name||'文书',hasBody:!!records.get(id)?.sourceBody}));
    const operationRecord=chapters.find(chapter=>chapter.title==='手术记录');
    const operationBody=records.get(operationRecord?.id)?.sourceBody||'';
    const operation=(operationBody.match(/(?:^|\n)[ \t]*(?:手术名称|手术方式)[ \t]*[：:][ \t]*([^\n]+)/)?.[1]||'').split(/　| {2,}/)[0].trim().slice(0,160);
    return {id:item.caseId,title:item.title,department:item.department,caseType:item.caseType,operation,
      bodyUrl:manifest.bodies[item.department+'\0'+item.group]||null,chapters};
  });
  writeFileSync(new URL('note-cases.json',directory),JSON.stringify(noteCases));
}

// These browser assets are used exclusively by the temporarily paused library.
const recordFiles = new Set([
  'case-workspace-preview.css','library-personal.css','library-personal.js','library-loader.js',
  'library-ui.js','comorbidity-modules.js','special-exams.js','search-core.js','cms-core.js'
]);

export function publishPatellaCards(directory,{assetBaseUrl=null}={}) {
  const source = new URL('../content/fracture-atlas/patella/', import.meta.url);
  const page = new URL('classification.html', directory);
  let html = readFileSync(page, 'utf8');
  mkdirSync(new URL('assets/', directory), {recursive:true});
  for (const file of PATELLA_CARDS) {
    const number = file.slice(0, 2);
    const marker = 'data-card="' + number + '"';
    if (html.split(marker).length !== 2) throw new Error('Expected one patella card slot for ' + number);
    const name = patellaImageName(number, assetDigest(source, file));
    if (!assetBaseUrl) copyFileSync(new URL(file, source), new URL('assets/' + name, directory));
    html = html.replace(marker, marker + ' data-src="' + atlasImageUrl(assetBaseUrl, name) + '"');
  }
  writeFileSync(page, html);
}

export function buildSite(directory, output, {recordsEnabled = RECORD_TEMPLATES_ENABLED, externalModels = false,
  atlasAssetBaseUrl = process.env.ATLAS_ASSET_BASE_URL} = {}) {
  // Empty ATLAS_ASSET_BASE_URL keeps images in dist/assets/ (local mode).
  // Set it (Vercel Production and Preview) to serve atlas images from R2
  // instead, e.g. https://assets.wdyxzl.icu/atlas . See docs/deployment-workflow.md.
  const assetBaseUrl = normalizeAtlasAssetBaseUrl(atlasAssetBaseUrl);
  // Vercel gives index.html precedence. The library rewrite has its own target.
  rmSync(directory,{recursive:true,force:true});
  mkdirSync(directory,{recursive:true});
  for (const file of PUBLIC_FILES) {
    if (recordsEnabled || !recordFiles.has(file)) copyFileSync(new URL('../'+sourcePath(file),import.meta.url),new URL(file,directory));
  }
  writeFileSync(new URL('home.html',directory),output);
  writeFileSync(new URL('index.html',directory),output);
  const clinical = recordsEnabled
    ? compileClinicalSite(readFileSync(new URL('../index.html',import.meta.url),'utf8'),directory)
    : null;
  const manifest = clinical?.manifest;
  if (clinical) writeNoteCases(directory, manifest, clinical.publication);
  const ecg=compileEcg(directory);
  publishPatellaCards(directory,{assetBaseUrl});
  publishLimbAtlas(directory,'lower',{assetBaseUrl,compress:externalModels});
  publishLimbAtlas(directory,'upper',{assetBaseUrl,compress:externalModels});
  // Written before asset versioning so /search and /materials/library pick up content-hashed URLs.
  const search=writeSiteSearch(directory,manifest,clinical?.publication.published);
  writeDiseases(directory);
  writePinyinRuntime(directory);
  const pdfjs=copyPdfjsAssets(directory);
  writeBuiltNavigation(directory,{recordsEnabled});
  writeBuiltDepartmentPages(directory,{recordsEnabled});
  writeWorkspaceSections(directory, readFileSync(new URL('home.html',directory), 'utf8'),
    readFileSync(new URL('../workstation-sections.html',import.meta.url), 'utf8'), manifest);
  if (!recordsEnabled) writePausedLibrary(directory);
  writeErrorReporter(directory);
  writeAssetVersions(directory);
  publishAnatomy(directory, {externalModels});
  publishFractures(directory, {externalModels});
  const config = JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
  if (externalModels) verifyAnatomyRelease(directory, config);
  assertPublicResources(directory,config,manifest);
  console.log('Built site in dist/ (record templates '+(recordsEnabled?'enabled':'paused')+')');
  console.log('Built site search index ('+search.documents.length+' entries)');
  if(pdfjs.copied)console.log('Copied PDF.js assets ('+pdfjs.files+' files)');
  console.log('Built ECG shell assets/'+ecg.name+' ('+Math.round(ecg.bytes/1024)+' KB) and data assets/'+ecg.dataName+' ('+ecg.entries+' entries, '+Math.round(ecg.dataBytes/1024)+' KB)');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = buildHome(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  const target = new URL('../home.html', import.meta.url);
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== output) throw new Error('Run npm run build to refresh home.html');
  } else {
    writeFileSync(target, output);
    const recordsEnabled = RECORD_TEMPLATES_ENABLED || process.argv.includes('--with-record-templates');
    // Both deployment CI and the weekly report request the external atlas on
    // the CLI. Keep their build identical to Vercel, and the local tests offline.
    const externalModels = process.argv.includes('--external-anatomy') ||
      (!recordsEnabled && Boolean(normalizeAtlasAssetBaseUrl(process.env.ATLAS_ASSET_BASE_URL)));
    buildSite(new URL('../dist/',import.meta.url), output, {
      recordsEnabled, externalModels
    });
  }
}
