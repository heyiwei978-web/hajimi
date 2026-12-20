(() => {
  'use strict';
  const labels={nonoperative:'可考虑非手术',evaluate:'重点评估手术',clarify:'需补充评估'};
  const lowerAreas={103:[103,104],105:[105],108:[108,4],109:[109,110],112:[112,18],113:[113,114,6,19],115:[115,116,20],117:[117,118,5],119:[119],120:[120,121,122,123,124,7,21],125:[125,126,127,128,129,130,131],132:[132,133,134,135,11]};
  const node=(tag,text,cls)=>{
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  };
  function button(label,action,cls){
    const b=node('button',label,cls);
    b.type='button';
    b.addEventListener('click',action);
    return b;
  }
  const linkTo=(href,label,other=false)=>{
    const a=node('a',label);
    a.href=href;
    if(other){a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';}
    return a;
  };
  const normalized=value=>String(value).normalize('NFKC').toLowerCase().replace(/[\s/·–—-]+/g,'');
  const status=card=>card.review==='approved'?(card.id.startsWith('P')?'已审髌骨原图':'已医学审核'):'待医学审核';
  const stateBadge=card=>node('span',status(card),'ll-state '+(card.review==='approved'?'ll-approved':'ll-pending'));
  const references=refs=>{
    const group=node('details',undefined,'ll-refs');
    group.append(node('summary','专业资料与原文链接'));
    for(const [i,url] of refs.entries())group.append(linkTo(url,(i+1)+' · '+new URL(url).hostname+' ↗',true));
    return group;
  };
  window.mountLimbAtlas=async (root,limb)=>{
    const upper=limb==='upper';
    const name=upper?'上肢':'下肢';
    const anchor='#'+limb+'-';
    const itemAreas=upper?{63:[63,22],59:[59,60,23],64:[64,65,66,67],45:[45,46,47],33:[33]}:lowerAreas;
    const meta=document.querySelector('meta[name="'+limb+'-atlas-index"]');
    const busy=node('p','正在读取'+name+'骨折图谱…');
    busy.setAttribute('role','status');
    root.replaceChildren(busy);
    let model;
    try {
      if(!meta?.content)throw new Error('Missing catalog');
      const response=await fetch(meta.content,{credentials:'same-origin'});
      if(!response.ok)throw new Error('Catalog unavailable');
      model=await response.json();
    } catch {
      busy.textContent='图谱暂时无法加载。请刷新重试，或返回骨科目录。';
      root.append(linkTo('/classification/guke','返回骨科目录'));
      return;
    }
    const {cards,sections,matrix}=model;
    const byKey=new Map(cards.map(c=>[c.key,c]));
    const byId=new Map(cards.map(c=>[c.id,c]));
    const intro=node('section',undefined,'ll-intro');
    const total=cards.filter(c=>c.review==='pending').length;
    document.title=name+'骨折分型图谱与手术指征｜哈基米工作站';
    const main=root.closest('main');
    main?.querySelector('.class-hero')?.remove();
    main?.querySelector('.class-notice')?.remove();
    root.removeAttribute('aria-live');
    const heading=node('h1',name+'骨折分型图谱');
    const back=linkTo('/classification/guke','返回骨科目录');
    const summary=node('p',cards.length+' 张图卡　·　'+total+' 张待医学审核　·　'+matrix.length+' 条分型与判读对照');
    intro.append(heading,back,summary,node('p','教学示意，不能据图量测或单独决定手术。新增图卡与分型对照均待医学审核。','ll-safety'));
    const advisory=node('details',undefined,'ll-advice');
    advisory.append(node('summary','读图说明、来源与审核范围'),
      node('p','依据《洛克伍德－格林成人骨折》第 8 版中文三卷核订版。页码按中文印刷页。各版分型、复位质量、非手术前提与手术指征应分别核对。历史分型与重叠组合可在“分型对照”检索。'),
      node('p',upper?'U 号对应核订版条目与组内图号。图中移位、病灶及假体组件仅作示意。治疗分组依赖软组织、血运、功能、复位与影像等临床条件，开放伤、灌注受损和疑似筋膜室综合征需紧急评估。':'P 号引用原髌骨 AI 教学图，原审核范围仅限这 25 张。L 对应核订版条目，X 为补充情境。其余图卡及新增对照待医学审核。治疗分组只描述图例情境，不可据图量测、诊断或独立决定手术。开放伤、灌注异常和疑似筋膜室综合征需紧急评估。'),
      node('p',cards.some(card=>card.artwork==='realistic'&&!card.id.startsWith('P'))?
        '写实插图由 AI 依据原教学图生成。部分原图参考骨表面模型投影。同一视角的全骨图与局部放大图取自同一张母图。不同视角和剖面图请按图注对照。插图没有测量比例，不能据此判断松动、病理诊断或愈合。':
        '图形包括原创矢量示意及骨表面模型的正交投影。三维示意保留解剖外形，另绘骨折、缺损与组件投影。虚线或着色提示需核实的区域，不能据此确定松动、病理诊断或愈合。'),
      linkTo('https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html','BodyParts3D',true),
      document.createTextNode(', © The Database Center for Life Science licensed under '),
      linkTo('https://creativecommons.org/licenses/by/4.0/','CC Attribution 4.0 International',true));
    intro.append(advisory);
    const tools=node('div',undefined,'ll-tools');
    const field=(name,el)=>{
      const wrap=node('label',name);wrap.append(el);tools.append(wrap);return el;
    };
    const select=(name,rows)=>{
      const el=field(name,node('select'));
      for(const [k,value] of rows)el.add(new Option(value,k));
      return el;
    };
    const search=field('按分型、图号或手术条件查找',node('input'));
    search.type='search';search.placeholder=upper?'例如 Neer、U063、舟骨':'例如 Garden、42B2、关节面';
    const section=select('解剖分区',[['','全部部位'],...sections.map((s,i)=>[i,s])]);
    const lane=select('评估方向',[['','全部方向'],...Object.entries(labels)]);
    const reviews=[['','全部状态'],['pending','待医学审核']];
    if(total<cards.length)reviews.push(['approved',upper?'已医学审核':'已审髌骨原图']);
    const pending=select('审核状态',reviews);
    const controls=node('div',undefined,'ll-controls');
    const mode=node('div',undefined,'ll-switch');
    const announce=node('span');
    announce.setAttribute('role','status');
    const grid=node('div',undefined,'ll-grid');
    const pages=node('nav',undefined,'ll-controls');
    pages.setAttribute('aria-label','图谱分页');
    const dialog=node('dialog',undefined,'ll-dialog');
    dialog.setAttribute('aria-label','教学图卡阅读');
    const bar=node('div',undefined,'ll-top');
    const content=node('div',undefined,'ll-content');
    dialog.append(bar,content);
    const state=new URLSearchParams(location.search);
    let related=Object.hasOwn(itemAreas,state.get('item'))?itemAreas[state.get('item')]:undefined, page=0, rows=[], which=state.get('mode')==='codes', index=0;
    const allCards=button('教学图卡',()=>switchTo(false));
    const allCodes=button('分型对照',()=>switchTo(true));
    const clear=button('重置筛选',()=>{reset();render();});
    mode.append(allCards,allCodes);
    controls.append(mode,announce,clear);
    function reset(){search.value='';section.value='';lane.value='';pending.value='';related=undefined;page=0;}
    function switchTo(value){which=value;page=0;render();}
    function updateUrl(id){
      const params=new URLSearchParams();
      if(which)params.set('mode','codes');
      if(related)params.set('item',state.get('item'));
      for(const [k,input] of Object.entries({q:search,section,lane,review:pending})){
        if(input.value && (k==='q'||k==='section'||!which))params.set(k,input.value);
      }
      if(page)params.set('page',String(page+1));
      const value=params.toString();
      history.replaceState(history.state,'',location.pathname+(value?'?'+value:'')+(id?anchor+id:''));
    }
    function material(a,b){
      const p=node('p');p.append(node('strong',a+'　'),document.createTextNode(b));return p;
    }
    let sequence=[];
    function examples(row){
      return row.keys.map(key=>byKey.get(key)).filter(Boolean);
    }
    function open(card,group){
      if(!card)return;
      sequence=group||(which?examples(rows.find(r=>r.keys.includes(card.key))||{keys:[card.key]}):rows);
      index=sequence.indexOf(card);
      const before=button('上一张',()=>open(sequence[index-1],sequence));
      const after=button('下一张',()=>open(sequence[index+1],sequence));
      before.disabled=index<1;after.disabled=index<0||index>=sequence.length-1;
      const title=node('strong',card.id);
      const close=button('关闭',()=>dialog.close());
      const previousFocus=bar.contains(document.activeElement)?document.activeElement.textContent:'';
      bar.replaceChildren(title,stateBadge(card),before,after,close);
      const photo=linkTo(card.src,'',true);
      photo.className='ll-photo';
      const image=new Image(card.width,card.height);
      image.alt=card.group+'，'+card.title+'。'+card.view+'。'+card.morph;
      const message=node('p','正在加载原图…');
      message.setAttribute('role','status');
      image.addEventListener('load',()=>{message.hidden=true;});
      image.addEventListener('error',()=>{message.hidden=false;message.textContent='图卡加载失败，请重新打开原图或刷新页面。';});
      image.src=card.src;
      photo.append(image);
      const side=node('div',undefined,'ll-side');
      side.append(linkTo(card.src,'查看高清原图 ↗',true),message,node('h3',card.group+' · '+card.title),
        node('p',labels[card.lane]+'　/　'+card.view),material('形态与判读',card.morph),material('手术指征',card.ind));
      if(card.criterion)side.append(material(card.criterion.name,card.criterion.rule));
      side.append(material('辨别要点',card.note),material('第 8 版',card.cite),node('p','教学示意，不能据图量测或单独决定手术。'));
      if(card.artwork==='projection')side.append(node('p','三维骨面定位 · BodyParts3D / DBCLS · CC BY 4.0。组件、缺损与裂线为示意。'));
      if(card.id.startsWith('P'))side.append(linkTo('/classification/guke/patella#patella-'+card.id.slice(1),'返回原髌骨图谱'));
      if(card.refs.length)side.append(references(card.refs));
      content.replaceChildren(photo,side);
      if(!dialog.open)dialog.showModal();
      content.scrollTop=0;
      const refocus=[before,after].find(b=>!b.disabled&&b.textContent===previousFocus);
      (refocus||close).focus({preventScroll:true});
      updateUrl(card.id);
    }
    function tile(c){
      const b=button('',()=>open(c),'ll-card');
      b.dataset.card=c.id;
      const img=new Image(384,288);
      img.alt=c.title+' · '+c.view;
      img.loading='lazy';img.decoding='async';img.src=c.thumb;
      const heading=node('span',undefined,'ll-head');
      heading.append(node('span',c.id),stateBadge(c));
      b.append(heading,img,node('small',c.group),node('strong',c.title),node('span',labels[c.lane],'ll-lane ll-'+c.lane));
      return b;
    }
    function comparison(c){
      const el=node('article',undefined,'ll-comparison');
      el.append(node('small',c.system+'　·　待医学审核'),node('h3',c.type),node('p',c.detail),material('手术评估',c.ind),material('资料定位',c.pages));
      const links=node('div',undefined,'ll-examples');
      const group=examples(c);
      for(const card of group){
        links.append(button(card.id+' · '+card.title,()=>open(card,group)));
      }
      if(links.childElementCount)el.append(links);
      if(c.refs.length)el.append(references(c.refs));
      return el;
    }
    const areas=new Map();
    for(const c of cards)if(!areas.has(c.n)&&!c.id.startsWith('X'))areas.set(c.n,c.region);
    const textIndex=new Map();
    const imageTerms=new Map();
    for(const row of matrix){
      textIndex.set(row,normalized([row.system,row.type,row.detail,row.ind,...examples(row).flatMap(c=>[c.id,c.group,c.title])].join(' ')));
      for(const k of row.keys)imageTerms.set(k,(imageTerms.get(k)||'')+' '+row.system+' '+row.type);
    }
    for(const c of cards){
      textIndex.set(c,normalized([c.id,c.group,c.title,c.ind,c.view,c.morph,c.note,c.criterion?.rule,imageTerms.get(c.key)].join(' ')));
    }
    function render(resetPage=true){
      if(resetPage)page=0;
      const term=normalized(search.value);
      const size=which?12:24;
      const base=which?matrix:cards;
      rows=base.filter(c=>{
        const region=which?areas.get(c.n):c.region;
        return (!related||related.includes(c.n)) && (!section.value||String(region)===section.value) &&
          (which||((!pending.value||c.review===pending.value)&&(!lane.value||c.lane===lane.value))) &&
          (!term||textIndex.get(c).includes(term));
      });
      lane.parentElement.hidden=which;pending.parentElement.hidden=which;
      allCodes.setAttribute('aria-pressed',String(which));allCards.setAttribute('aria-pressed',String(!which));
      const count=Math.max(1,Math.ceil(rows.length/size));
      page=Math.min(Math.max(0,page),count-1);
      announce.textContent=(related?'当前病种 · ':'')+rows.length+(which?' 条对照':' 张图卡')+'　'+(page+1)+' / '+count;
      grid.classList.toggle('ll-matrix',which);
      grid.replaceChildren(...rows.slice(page*size,(page+1)*size).map(which?comparison:tile));
      if(!rows.length)grid.append(node('p','未找到匹配项。可重置筛选或切换到分型对照。'));
      const turn=i=>{page=i;render(false);controls.scrollIntoView({block:'start'});allCards.focus({preventScroll:true});};
      const prev=button('上一页',()=>turn(page-1));
      const next=button('下一页',()=>turn(page+1));
      const jump=node('select');jump.setAttribute('aria-label','跳至页码');
      for(let n=0;n<count;n++)jump.add(new Option('第 '+(n+1)+' 页',n));
      jump.value=String(page);jump.addEventListener('change',()=>turn(+jump.value));
      prev.disabled=page===0;next.disabled=page===count-1;
      pages.replaceChildren(prev,jump,next);
      pages.hidden=count===1;
      updateUrl();
    }
    root.replaceChildren(intro,tools,controls,grid,pages,dialog);
    for(const [k,input] of Object.entries({q:search,section,lane,review:pending})){
      if(state.has(k))input.value=state.get(k);
      input.addEventListener(input===search?'input':'change',()=>{
        if(input===section)related=undefined;
        render();
      });
    }
    dialog.addEventListener('keydown',event=>{
      if(index<0)return;
      if(event.key==='ArrowLeft'&&index>0)open(sequence[index-1],sequence);
      if(event.key==='ArrowRight'&&index<sequence.length-1)open(sequence[index+1],sequence);
    });
    dialog.addEventListener('close',()=>{
      if(!which && index>=0){
        page=Math.floor(index/24);
        render(false);
        grid.querySelector('[data-card="'+rows[index].id+'"]')?.focus({preventScroll:true});
      }else updateUrl();
    });
    const jumpToCard=hash=>{
      const row=hash.startsWith(anchor)?byId.get(hash.slice(anchor.length)):undefined;
      if(row){if(!which&&!rows.includes(row)){reset();render();}open(row);}
    };
    const initial=location.hash;
    page=/^\d+$/.test(state.get('page'))?Number(state.get('page'))-1:0;
    render(false);
    jumpToCard(initial);
    window.addEventListener('hashchange',()=>jumpToCard(location.hash));
  };
})();
