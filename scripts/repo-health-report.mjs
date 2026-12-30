import {execFileSync} from 'node:child_process';
import {existsSync,lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const day=86400000;
const limits={review:14,late:30,stale:60,lines:500,bytes:10444341};
const read=file=>readFileSync(file,'utf8');
const childEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(GITHUB_TOKEN|GH_TOKEN)$/i.test(k)));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024,
  env:{...childEnv(),GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}});
const count=(rows,key)=>rows.filter(row=>row[key]).length;
const clean=value=>String(value).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
const cell=value=>clean(value).replace(/[&<>|\\\x60*[\]_!~]/g,char=>'&#'+char.charCodeAt(0)+';');
const delta=(current,last)=>Number.isSafeInteger(current)&&Number.isSafeInteger(last)?current-last:null;

// Keep data modules out of the source trend while counting references from them.
const dataModule=/^(?:record-quality-v2\.js|api\/_duty-orders-seed\.js|scripts\/fixtures\/|content\/|js\/(?:ecg-(?:.*-)?data(?:-\d+)?|classification-(?:data|detail-v2-.+)|labs-data|ortho-exam-scenarios|writer-packs-guke-.+|note-documents|comorbidity-modules)\.js$)/;
export function scanSource(files,when){
  const words=new Map(),large=[],functions=[],todos=[];
  let lines=0,total=0;
  for(const {file,text} of files){
    for(const name of text.match(/[a-zA-Z_$][\w$]*/g)||[])words.set(name,(words.get(name)||0)+1);
    if(dataModule.test(file))continue;
    total++;
    const rows=text.split('\n');
    if(rows.at(-1)==='')rows.pop();
    lines+=rows.length;
    if(rows.length>limits.lines)large.push({file,lines:rows.length});
    rows.forEach((row,i)=>{
      const line=i+1,fn=row.match(/^\s*(?:async\s+)?function\s+([a-zA-Z_$][\w$]*)\s*\(/);
      if(fn)functions.push({file,line,name:fn[1]});
      const todo=row.match(/(?:^|[;{}])\s*(?:\/\/|\/\*+|^\s*\*|<!--)\s*(TODO|FIXME)\b/i);
      if(todo)todos.push({file,line,kind:todo[1].toUpperCase(),at:when(file,line)});
    });
  }
  const candidates=functions.filter(f=>words.get(f.name)===1).map(({file,line})=>({file,line}));
  todos.sort((a,b)=>(a.at||'~').localeCompare(b.at||'~'));
  return {files:total,lines,large:large.sort((a,b)=>b.lines-a.lines),candidates,todos};
}

function sources(){
  const paths=git('ls-files','-z').split('\0').filter(f=>/\.(?:[cm]?js|html|css)$/.test(f)&&!/^(\.agents\/|docs\/|home\.html$)/.test(f));
  const shallow=git('rev-parse','--is-shallow-repository').trim()==='true';
  return scanSource(paths.filter(f=>lstatSync(join(root,f)).isFile()).map(file=>({file,text:read(join(root,file))})),(file,line)=>{
    if(shallow)return null;
    try{
      const stamp=git('blame','--line-porcelain','-L',line+','+line,'HEAD','--',file).match(/^author-time (\d+)$/m);
      return stamp?new Date(Number(stamp[1])*1000).toISOString():null;
    }catch{return null;}
  });
}

export function measureDist(dir){
  if(!existsSync(dir)||!lstatSync(dir).isDirectory())return null;
  const files=[];
  function visit(folder,prefix){
    for(const item of readdirSync(folder,{withFileTypes:true})){
      const file=prefix+item.name,full=join(folder,item.name);
      if(item.isDirectory())visit(full,file+'/');
      else if(item.isFile())files.push({file,bytes:lstatSync(full).size});
    }
  }
  visit(dir,'');
  return {files:files.length,bytes:files.reduce((n,f)=>n+f.bytes,0),top:files.sort((a,b)=>b.bytes-a.bytes||a.file.localeCompare(b.file)).slice(0,10)};
}

export function summarizePackages(outdated,audit){
  return {outdated:outdated&&!outdated.error?Object.keys(outdated).length:null,
    vulnerabilities:audit?.metadata?.vulnerabilities?.total??null};
}

function registry(command){
  const env=childEnv();
  try{
    const output=execFileSync('npm',[command,'--json','--ignore-scripts','--fetch-timeout=18000','--fetch-retries=1','--fetch-retry-mintimeout=800'],{
      cwd:root,env,shell:process.platform==='win32',encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']});
    return JSON.parse(output);
  }catch(error){
    try{return error.status===1?JSON.parse(error.stdout):null;}catch{return null;}
  }
}

async function getPublic(url){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw new Error('CI 查询失败');
  return res.json();
}

// A token with only contents and PR access may lack checks access on a public repo.
export async function publicCI(repo,oid,get=getPublic){
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||!/^[a-f0-9]{40}$/.test(oid))return 'UNKNOWN';
  const base='https://api.github.com/repos/'+repo+'/commits/'+oid;
  try{
    const [checks,status]=await Promise.all([get(base+'/check-runs?per_page=100'),get(base+'/status')]);
    const states=checks.check_runs.map(run=>run.conclusion||'pending');
    if(status.total_count)states.push(status.state);
    if(states.some(s=>['error','failure','timed_out','action_required','startup_failure'].includes(s)))return 'FAILURE';
    if(!states.length||checks.total_count!==checks.check_runs.length)return 'UNKNOWN';
    if(states.includes('pending'))return 'PENDING';
    return states.every(s=>['success','neutral','skipped'].includes(s))?'SUCCESS':'UNKNOWN';
  }catch{return 'UNKNOWN';}
}

async function queryGitHub(query,variables){
  const response=await fetch('https://api.github.com/graphql',{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({query,variables})});
  if(!response.ok)throw new Error('GitHub HTTP '+response.status);
  const {data,errors}=await response.json();
  if(errors?.length&&errors.every(e=>e.type==='FORBIDDEN')&&query.includes('statusCheckRollup')){
    const fallback=query.replace('commits(last:1){nodes{commit{statusCheckRollup{state}}}}','');
    return queryGitHub(fallback,variables);
  }
  if(errors?.length||!data?.repository?.items)throw new Error('GitHub 数据不完整');
  const repo=variables.owner+'/'+variables.name;
  if(data.repository.isPrivate===false&&query.includes('headRefOid')&&query.includes('[OPEN]')){
    for(const p of data.repository.items.nodes){
      if(!p.commits?.nodes[0]?.commit?.statusCheckRollup)p.ci=await publicCI(repo,p.headRefOid);
    }
  }
  return data.repository.items;
}

export async function collectGitHub(ask=queryGitHub,repo=process.env.GITHUB_REPOSITORY||'heyiwei978-web/hajimi'){
  const [owner,name]=repo.split('/');
  async function pages(selection,fields){
    const rows=[],seen=new Set();
    let cursor=null;
    do{
      const query='query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){isPrivate items:'+
        selection+',after:$cursor){nodes{'+fields+'} pageInfo{hasNextPage endCursor}}}}';
      const {nodes,pageInfo}=await ask(query,{owner,name,cursor});
      rows.push(...nodes);
      cursor=pageInfo.hasNextPage?pageInfo.endCursor:null;
      if(pageInfo.hasNextPage&&(!cursor||seen.has(cursor)))throw new Error('GitHub 分页不完整');
      seen.add(cursor);
    }while(cursor);
    return rows;
  }
  const open=await pages('pullRequests(first:50,states:[OPEN]','number title createdAt isDraft headRefOid commits(last:1){nodes{commit{statusCheckRollup{state}}}}');
  const pulls=open.map(({number,title,createdAt,isDraft,commits,ci})=>({number,title:clean(title),createdAt,isDraft,
    ci:commits?.nodes[0]?.commit?.statusCheckRollup?.state||ci||'UNKNOWN'}));
  const refs=await pages('refs(first:100,refPrefix:"refs/heads/"','name target{...on Commit{oid committedDate}}');
  const branches=refs.map(({name,target})=>({name,oid:target.oid,committedDate:target.committedDate}));
  const merged=await pages('pullRequests(first:100,states:[MERGED],baseRefName:"main"','headRefName headRefOid');
  return {pulls,branches,merged};
}

function review(github,now,p0){
  const age=date=>(now-Date.parse(date))/day;
  const pulls=github.pulls.map(p=>{
    const days=age(p.createdAt),red=['FAILURE','ERROR'].includes(p.ci);
    if(days>limits.late&&red)p0.push('PR #'+p.number);
    const action=red?'复查失败任务':p.isDraft?'说明待审条件':days>limits.review?'推进或说明保留原因':p.ci==='SUCCESS'?'等待人工审核':'核对检查状态';
    return {...p,days:Math.floor(days),over14:days>limits.review,over30:days>limits.late,action};
  }).sort((a,b)=>b.days-a.days);
  const merged=new Set(github.merged.map(m=>m.headRefName+'@'+m.headRefOid));
  const branches=github.branches.map(b=>({...b,stale:age(b.committedDate)>limits.stale,
    merged:b.name!=='main'&&merged.has(b.name+'@'+b.oid)})).sort((a,b)=>a.committedDate.localeCompare(b.committedDate));
  return {pulls,branches,counts:{open:pulls.length,drafts:count(pulls,'isDraft'),over14:count(pulls,'over14'),over30:count(pulls,'over30'),
    branches:branches.length,merged:count(branches,'merged'),stale:count(branches,'stale')}};
}

export function assess({now=Date.now(),source,dist,github,previous,packages,notes=[]}){
  previous=previous?.snapshot??previous;
  if(dist?.files===0)dist=null;
  const p0=[];
  if(dist?.bytes>limits.bytes)p0.push('dist');
  const remote=github?review(github,now,p0):null;
  const at=new Date(now).toISOString(),snapshot={at,lines:source.lines,bytes:dist?.bytes??null};
  return {version:1,at,limits,p0,notes,remote,source,dist,packages:packages||summarizePackages(null,null),
    storage:{blob:null,r2:null},snapshot,previousAt:Number.isFinite(Date.parse(previous?.at))?new Date(previous.at).toISOString():null,
    delta:{lines:delta(source.lines,previous?.lines),bytes:delta(dist?.bytes,previous?.bytes)}};
}

const number=value=>value??'未取得';
const change=n=>n===null?'无可比值':(n>0?'+':'')+n;
export function summary(r){
  const s=r.source,c=r.remote?.counts;
  return ['# 仓库健康报告 · '+r.at.slice(0,10)+' UTC','P0 · '+(r.p0.join('、')||'已检查项未触发'),
    c?'开放 PR '+c.open+'（草稿 '+c.drafts+'），超 14 天 '+c.over14+'，超 30 天 '+c.over30+'。分支 '+c.branches+'，已合入仍保留 '+c.merged+'，超 60 天 '+c.stale+'。':'GitHub 数据未取得，跳过 PR 与分支判断。',
    '源码 '+s.lines+' 行，超 500 行 '+s.large.length+' 个文件，疑似未引用函数 '+s.candidates.length+' 个，待办 '+s.todos.length+' 项。',
    r.dist?'dist '+r.dist.bytes+' B / 预算 '+r.limits.bytes+' B · '+(r.dist.bytes>r.limits.bytes?'超限':'未超限'):'dist 未构建，跳过体积判断。',
    '依赖过期 '+number(r.packages.outdated)+'，已知漏洞 '+number(r.packages.vulnerabilities)+'。',...r.notes].join('\n\n')+'\n';
}

export function markdown(r){
  const out=[summary(r),'## 历史摘要','上期 '+(r.previousAt||'未提供日期')+'，行数变化 '+change(r.delta.lines)+'，dist 字节变化 '+change(r.delta.bytes)+'。'];
  function table(title,head,rows){
    out.push('## '+title,rows.length?[head,head.map(()=>'---'),...rows].map(row=>'| '+row.map(cell).join(' | ')+' |').join('\n'):'无。');
  }
  if(r.remote){
    for(const draft of [false,true])table(draft?'草稿 PR':'待审 PR',['编号','标题','完整天数','超 14 / 30 天','CI','建议'],
      r.remote.pulls.filter(p=>p.isDraft===draft).map(p=>['#'+p.number,p.title,p.days,p.over30?'30+':p.over14?'14+':'—',p.ci,p.action]));
    table('远程分支',['名称','最后提交 UTC','精确合入证据','超 60 天'],
      r.remote.branches.map(b=>[b.name,b.committedDate,b.merged?'有':'未认定',b.stale?'是':'—']));
  }
  table('超长源码',['路径','行数'],r.source.large.map(f=>[f.file,f.lines]));
  table('疑似未引用函数 · 仅供核查',['路径','行'],r.source.candidates.map(f=>[f.file,f.line]));
  table('最早的 10 条待办',['类型','路径','行','原行日期 UTC'],r.source.todos.slice(0,10).map(v=>[v.kind,v.file,v.line,v.at||'未知']));
  if(r.dist)table('构建体积前十',['相对路径','字节'],r.dist.top.map(f=>[f.file,f.bytes]));
  out.push('## 存储余量','无法自动读取，需人工在后台查看。Vercel → Storage → Blob → 对应存储的 Usage。Cloudflare → R2 → 对应存储桶的 Metrics。未读取任何生产对象。');
  return out.join('\n\n')+'\n';
}

export async function collect({offline=false,previous,ask}={}){
  const notes=[];
  let github;
  if(!offline&&(ask||process.env.GITHUB_TOKEN)){
    try{github=await collectGitHub(ask);}
    catch{notes.push('GitHub 查询失败或数据不完整，检查权限、网络与限额。');}
  }else notes.push(offline?'离线模式，跳过 GitHub 和 npm 查询。':'未配置 GITHUB_TOKEN，跳过远端查询。');
  const packages=offline?null:summarizePackages(registry('outdated'),registry('audit'));
  return assess({source:sources(),dist:measureDist(join(root,'dist')),github,previous,packages,notes});
}

export function exitStatus(r,strict=false){
  if(r.p0.length)return 1;
  const incomplete=!r.remote||r.remote.pulls.some(p=>p.ci==='UNKNOWN')||!r.dist?.files||Object.values(r.packages).includes(null);
  return strict&&incomplete?2:0;
}

async function main(args){
  const option=k=>args.includes(k)?args[args.indexOf(k)+1]:null;
  const previous=option('--previous');
  const r=await collect({offline:args.includes('--offline'),previous:previous&&existsSync(previous)?JSON.parse(read(previous)):null});
  console.log(args.includes('--json')?JSON.stringify(r,null,2):markdown(r));
  process.exitCode=exitStatus(r,args.includes('--strict'));
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  main(process.argv.slice(2)).catch(()=>{console.error('报告采集失败，请检查工作树、Git 与历史摘要。');process.exitCode=2;});
}
