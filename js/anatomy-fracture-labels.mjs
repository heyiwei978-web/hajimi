import {ramp,vector} from './anatomy-fracture-bone.mjs';

function element(parent,tag,attrs={}) {
  const node = document.createElementNS(parent.namespaceURI,tag);
  parent.append(node);
  return set(node,attrs);
}
function set(node,attrs) {
  for (const [key,value] of Object.entries(attrs)) {
    if (node.getAttribute(key)!==String(value)) node.setAttribute(key,value);
  }
  return node;
}

const teal = '#92efda', pale = '#eaf3f8', ochre = '#f7c68b';
function marker(root) {
  const g = element(root,'g');
  const line = element(g,'path',{fill:'none','stroke-width':1.2,'stroke-linejoin':'round'});
  const dot = element(g,'circle',{r:3.45,stroke:'#17202c','stroke-width':1.6});
  const box = element(g,'rect',{rx:6,fill:'#101c27','fill-opacity':.95,'stroke-opacity':.5});
  const title = element(g,'text',{fill:pale,'font-weight':560,'text-anchor':'middle'});
  return arg=>{
    set(g,{visibility:arg?'visible':'hidden'});
    if (!arg) {
      set(title,{visibility:'hidden'});
      return;
    }
    const {text,x,y,bx,by,w,h,left,ink,font} = arg;
    const tip = left ? bx+w : bx;
    set(title,{x:bx+w/2,y:by+font*.35,'font-size':font,visibility:'visible'});
    if (title.textContent!==text) title.textContent=text;
    set(line,{stroke:ink,d:'M'+x+' '+y+' L'+(tip+(left?10:-10))+' '+by+' H'+tip});
    set(dot,{cx:x,cy:y,fill:ink});
    set(box,{x:bx,y:by-h/2,width:w,height:h,stroke:ink});
  };
}

function cArm(svg) {
  const g = element(svg,'g');
  const guide = element(g,'g',{'stroke-linecap':'round','data-landmarks':'true'});
  // A dark underlay keeps each landmark legible across both cortex and air.
  const rays = [teal,teal,ochre].map((ink,i)=>['#132638',ink].map((stroke,k)=>element(guide,'line',{
    stroke,'stroke-width':(i===2?2:1.6)+(k?0:1.65),'stroke-dasharray':i===2?'none':'4 3'
  })));
  const badge = element(g,'rect',{x:-50,y:-11,width:100,height:22,rx:7,fill:'#091724','fill-opacity':.93});
  const icon = element(g,'g',{fill:'none',stroke:'#a2c2cc','stroke-width':1.7,'stroke-linecap':'round'});
  element(icon,'path',{d:'M4 -6 A7 7 0 1 0 4 6 M3 -4 L5 -8 M3 4 L5 8 M-7 0 h-3 v7 h4'});
  const label = element(g,'text',{fill:pale,'text-anchor':'middle',x:10,y:4,'font-weight':550});
  return (v,amount,small)=>{
    set(g,{visibility:v?'visible':'hidden'});
    if (!v) return;
    const size = small ? 11 : 13, w = size*(v.title.length+3.4)+24;
    set(g,{opacity:amount,transform:'translate('+(v.x+v.diameter*.5)+' '+(v.y+v.diameter*.91)+')'});
    set(badge,{x:-w/2,width:w});
    set(icon,{transform:'translate('+(-w/2+16)+' 0)'});
    set(label,{'font-size':size});
    const title = v.title+' · 示意';
    if (label.textContent!==title) label.textContent=title;
    set(guide,{display:v.marks?'inline':'none',transform:'translate(0 '+(-v.diameter*.41)+')'});
    v.marks?.forEach(([[x1,y1],[x,y]],i)=>{
      const t=ramp(v.fraction,.035+i*.14,.36+i*.14);
      rays[i].forEach(ray=>set(ray,{x1,y1,x2:x1+(x-x1)*t,y2:y1+(y-y1)*t,opacity:t>0?1:0}));
    });
  };
}

function positioning(svg) {
  const g = element(svg,'g');
  element(g,'rect',{x:0,y:0,rx:15,width:155,height:218,fill:'#0c1924',stroke:'#416373',opacity:.96});
  const text = (x,y,s,ink=pale)=>{
    element(g,'text',{x,y,fill:ink,'font-size':13,'text-anchor':'middle'}).textContent=s;
  };
  text(77.5,23,'仰卧牵引 · 示意');
  element(g,'path',{d:'M29 36 H115 V153 H29 Z',fill:'#223744',stroke:'#394f60'});
  const outline = element(g,'g',{fill:'none','stroke-linecap':'round','stroke-linejoin':'round'});
  element(outline,'path',{d:'M45 85 Q35 59 49 49 H87 Q99 55 91 85 L93 103 H43 Z',
    stroke:'#91a8b8',fill:'#415260','stroke-width':1.2});
  element(outline,'path',{d:'M55 101 L55 173 M81 101 L116 134 L132 152',stroke:'#91a8b8','stroke-width':17});
  element(outline,'path',{d:'M55 101 L55 173 M81 101 L116 134 L132 152',stroke:'#415260','stroke-width':14});
  element(outline,'path',{d:'M55 105 V178 M48 171 L55 179 L62 171',stroke:teal,'stroke-width':2.4});
  element(outline,'path',{d:'M86 102 L117 123 M116 117 L118 124 L109 124',stroke:ochre,'stroke-width':1.6});
  element(g,'circle',{cx:55,cy:103,r:5,fill:ochre});
  text(48,202,'右侧牵引',teal);
  text(114,178,'健侧外展',ochre);
  return (show,w,h,opacity)=>{
    const scale = Math.min(1.23,w*.307/155,h*.56/218);
    set(g,{visibility:show?'visible':'hidden',opacity,
      transform:'translate('+(w-scale*155-Math.min(w*.04,42))+' '+(h*.52-scale*109)+') scale('+scale+')'});
  };
}

// Draw a widening guide between two cortical landmarks in the current
// view. This is an annotation, never a calibrated measurement.
function spanGuide(root,nodes) {
  const g=element(root,'g');
  const bloom=element(g,'path',{fill:'none',stroke:ochre,'stroke-opacity':.28,
    'stroke-width':9,'stroke-linecap':'round'});
  const guide=element(g,'path',{fill:'none',stroke:'#ffd493','stroke-width':2,'stroke-linecap':'round'});
  return (spec,camera,w,h,time)=>{
    set(g,{visibility:spec?'visible':'hidden'});
    if (!spec) return;
    const points=spec.points.map(([id,p])=>{
      const v=vector(p).applyMatrix4(nodes.get(id).group.matrixWorld).project(camera);
      return [(v.x+1)*w*.5,(1-v.y)*h*.5];
    });
    const [[x,y],[u,v]]=points;
    const length=Math.hypot(x-u,y-v);
    if (length<6 || [x,y,u,v].some(a=>!Number.isFinite(a))) return set(g,{visibility:'hidden'});
    const dx=(y-v)/length*6,dy=(u-x)/length*6;
    const tick=(a,b)=>'M'+(a-dx)+' '+(b-dy)+'L'+(a+dx)+' '+(b+dy);
    const bridge='M'+x+' '+y+'L'+u+' '+v;
    set(g,{opacity:ramp(time,...spec.reveal)});
    set(bloom,{d:bridge});
    set(guide,{d:bridge+tick(x,y)+tick(u,v)});
  };
}

// A contour follows the actual designated surface samples in their own
// rigid groups. The lengths live in screen space only during the reveal.
function contourGuide(root,nodes) {
  const prior=element(root,'path',{fill:'none',stroke:'#487390','stroke-width':2.2,
    'stroke-linejoin':'round','stroke-dasharray':'6 4'});
  const backing=element(root,'path',{fill:'none',stroke:'#142236','stroke-width':5.4,
    'stroke-linejoin':'round','stroke-linecap':'round',pathLength:1});
  const line=element(root,'path',{fill:'none',stroke:ochre,'stroke-width':2.3,
    'stroke-linejoin':'round','stroke-linecap':'round',pathLength:1});
  return (samples,camera,w,h,time,contrast,compare)=>{
    set(prior,{visibility:compare?'visible':'hidden'});
    set(backing,{visibility:samples && contrast?'visible':'hidden'});
    set(line,{visibility:samples?'visible':'hidden'});
    if (!samples) return;
    if(compare) {
      // Same three landmarks before displacement, in the same camera.
      const points=samples.flatMap(([,path])=>path.map(xyz=>{
        const p=vector(xyz).project(camera);
        return [(p.x+1)*w*.5,(1-p.y)*h*.5].join(' ');
      }));
      set(prior,{d:'M'+points.join('L'),opacity:ramp(time,.13,.55)});
    }
    const points=samples.flatMap(([id,path])=>path.map(xyz=>{
      const p=vector(xyz).applyMatrix4(nodes.get(id).group.matrixWorld).project(camera);
      return ((p.x+1)*w*.5).toFixed(2)+' '+((1-p.y)*h*.5).toFixed(2);
    }));
    const f=ramp(time,.08,1.18);
    const path={d:'M'+points.join('L'),'stroke-dasharray':f+' 1.1',opacity:.9*f};
    if(contrast) set(backing,path);
    set(line,path);
  };
}

// A one-sided translucent warning follows the sampled inferior cortex.
// Its outer edge is only graphic padding. It depicts no vessel or nerve.
function deepMargin(root,nodes) {
  const g=element(root,'g',{'data-deep-margin':'true'});
  const shade=element(g,'path',{fill:ochre,'fill-opacity':.2,stroke:'none'});
  const rim=element(g,'path',{fill:'none',stroke:ochre,'stroke-width':2,
    'stroke-linecap':'round','stroke-dasharray':'5 3'});
  return (paths,camera,w,h,age,phase)=>{
    set(g,{display:paths?'inline':'none'});
    if (!paths) return;
    const point=p=>p.map(x=>x.toFixed(2)).join(' ');
    let bands='',edges='';
    for(const [id,samples] of paths) {
      const m=nodes.get(id).group.matrixWorld;
      const upper=[],lower=[];
      for(const xyz of samples) {
        const v=vector(xyz).applyMatrix4(m).project(camera);
        const p=vector(xyz).add(vector([0,-1,-.18])).applyMatrix4(m).project(camera);
        const dx=(p.x-v.x)*w,dy=(v.y-p.y)*h;
        const width=Math.min(25,w*.044)/Math.max(1e-6,Math.hypot(dx,dy));
        const x=(1+v.x)*w/2,y=(1-v.y)*h/2;
        upper.push(point([x,y]));
        lower.push(point([x+dx*width,y+dy*width]));
      }
      const line='M'+upper.join('L');
      edges+=line;
      bands+=line+'L'+lower.reverse().join('L')+'Z';
    }
    set(rim,{d:edges});
    set(shade,{d:bands});
    set(g,{opacity:ramp(age,.27,.91)*phase});
  };
}

// Keep both tips tied to the original cortical edges. The arrows show
// relative travel only. They are not a scale or a force measurement.
function compressionGuide(root,nodes) {
  const g=element(root,'g',{'data-compression':'true'});
  const arrows=[teal,ochre].map(color=>['#132638',color].map((stroke,i)=>
    element(g,'path',{fill:'none',stroke,'stroke-width':i?2.25:4.4,
      'stroke-linecap':'round','stroke-linejoin':'round'})));
  return (samples,camera,w,h,t)=>{
    set(g,{display:samples && t>=.41?'inline':'none'});
    if(!samples || t<.41) return;
    const [[x,y],[u,v]]=samples.map(([id,at])=>{
      const p=vector(at).applyMatrix4(nodes.get(id).group.matrixWorld).project(camera);
      return [(p.x+1)*w/2,(1-p.y)*h/2];
    });
    const dx=u-x,dy=v-y,d=Math.hypot(dx,dy);
    if(d<.01) return set(g,{display:'none'});
    const a=dx/d,b=dy/d;
    const length=Math.min(w*.054,36);
    const path=(x,y,sign)=>{
      const p=(along,across)=>(x-sign*a*along-b*across)+' '+(y-sign*b*along+a*across);
      const gap=3+length*.4*(1-ramp(t,.7,.88));
      return 'M'+p(length+gap,0)+'L'+p(gap,0)+'M'+p(gap+6,-4.5)+'L'+p(gap,0)+'L'+p(gap+6,4.5);
    };
    set(g,{opacity:ramp(t,.41,.56)*(1-ramp(t,.94,1))});
    arrows[0].forEach(l=>set(l,{d:path(x,y,1)}));
    arrows[1].forEach(l=>set(l,{d:path(u,v,-1)}));
  };
}

// Both halves are projected independently. No line may bridge the
// displaced fragments even while the full limb is in view.
function extensorGuide(root,nodes) {
  const g=element(root,'g',{'data-extensor':'true'});
  const segments=[0,1].map(()=>({
    lines:['#132638',teal].map((stroke,i)=>element(g,'path',
      {fill:'none',stroke,'stroke-width':i?2.2:4.8,'stroke-linecap':'round','stroke-linejoin':'round',pathLength:1})),
    end:element(g,'circle',{fill:ochre,stroke:'#533826','stroke-width':1.35})
  }));
  const ribbon=element(g,'path',{fill:teal,'fill-opacity':.113,stroke:teal,'stroke-dasharray':'4 3','stroke-width':1.3});
  return (shot,camera,w,h,t)=>{
    const {chain,outline}=shot;
    set(g,{display:chain || outline?'inline':'none'});
    if(!chain && !outline) return;
    const project=([id,p])=>{
      const v=vector(p).applyMatrix4(nodes.get(id).group.matrixWorld).project(camera);
      return [(v.x+1)*w*.5,(1-v.y)*h*.5];
    };
    const line=pts=>'M'+pts.map(([x,y])=>x.toFixed(2)+' '+y.toFixed(2)).join('L');
    const show=chain ? ramp(t,.1,.94) : ramp(t,.29,.61)*(1-ramp(t,.88,1));
    set(g,{opacity:show});
    if(outline) set(ribbon,{d:line(outline.map(project))+'Z'});
    set(ribbon,{visibility:outline?'visible':'hidden'});
    for(const [i,{lines,end}] of segments.entries()) {
      for(const l of [...lines,end]) set(l,{visibility:chain?'visible':'hidden'});
      if(!chain) continue;
      const points=chain[i].map(project);
      const [cx,cy]=points.at(-1);
      for(const l of lines) set(l,{d:line(points),'stroke-dasharray':show+' 1.1'});
      set(end,{cx,cy,r:3.8+.58*Math.sin(5*t),opacity:ramp(t,1.64,2.58)});
    }
  };
}

// Labels are built once. Only projected anchors and text change per frame.
// The right-hand fluoroscopy field has its own reserved margin.
export function overlay(svg,nodes) {
  const group = element(svg,'g');
  const span = spanGuide(group,nodes);
  const contour = contourGuide(group,nodes);
  const danger = deepMargin(group,nodes);
  const compression = compressionGuide(group,nodes);
  const extension = extensorGuide(group,nodes);
  const markers = Array.from({length:4},()=>marker(group));
  const views = [cArm(svg),cArm(svg)];
  const diagram = positioning(svg);
  const badge = element(svg,'g');
  const panel = element(badge,'rect',{rx:6,fill:'#162632',stroke:ochre,'stroke-opacity':.46,'fill-opacity':.94});
  const message = element(badge,'text',{fill:ochre,'text-anchor':'middle','font-weight':550});
  return (shot,info,camera,w,h,plates,level,phase,board,age=0)=>{
    const small = w<560, font = small?12.5:15;
    const margin = Math.round(Math.max(10,Math.min(31,w*.031)));
    const rightBusy = Boolean(shot.projection || shot.position);
    const leftRows = [], rightRows = [];
    const plans = [];
    const id = board.fx.classification;
    const inset = shot.field==='outer' ? '外侧入路' : shot.field==='inner' ? '内侧入路' : '局部放大';
    const note = shot.stage==='break' ? id+' · 待医学审核' :
      shot.window ? inset+' · 层次示意' : '';
    const skeletal = Boolean(board.fx.skeletal);
    const max = (note?4:5) - plates.length - (shot.position?1:0) - (skeletal?1:0);
    span(shot.spanGuide,camera,w,h,info.time);
    contour(shot.contour,camera,w,h,age,shot.contrast,shot.compare);
    danger(shot.deepMargin,camera,w,h,age,phase);
    compression(shot.compression,camera,w,h,age/shot.seconds);
    extension(shot,camera,w,h,shot.outline?age/shot.seconds:age);
    for (const [name,point,side,row,parent,ink=teal,after] of info.labels.slice(0,Math.min(4,max))) {
      if (after!=null && info.time<after) continue;
      const p = vector(point);
      if (parent) p.applyMatrix4(nodes.get(parent).group.matrixWorld);
      p.project(camera);
      const x = Math.round(w*(1+p.x)*.5), y = Math.round(h*(1-p.y)*.5);
      if (x<0 || x>w || y<0 || y>h) continue;
      const left = rightBusy || side==='left';
      const bw = Math.ceil(font*Array.from(name).reduce((a,c)=>a+(c.charCodeAt(0)<128?.56:1),0)+18);
      const bh = font+13;
      const occupied = left?leftRows:rightRows;
      const bottom=left && skeletal ? h-129 : h-73;
      let by = Math.round(Math.min(bottom-13,Math.max(91,h*row)));
      const eligible = v=>v>=79 && v<=bottom && occupied.every(r=>Math.abs(v-r)>=bh+6);
      const bx = left ? margin : w-bw-margin;
      const alternatives = [0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6].map(i=>by+i*(bh+7));
      by = alternatives.find(v=>eligible(v) && (x<bx-13 || x>bx+bw+13 || Math.abs(v-y)>bh*.85))
        ?? alternatives.find(eligible) ?? by;
      occupied.push(by);
      plans.push({text:name,x,y,bx,by,w:bw,h:bh,left,ink,font});
    }
    set(group,{opacity:phase});
    markers.forEach((m,i)=>m(plans[i]));
    views.forEach((v,i)=>v(plates[i],level,small));
    diagram(shot.position,w,h,phase);
    set(badge,{visibility:note?'visible':'hidden',opacity:phase});
    if (note) {
      const f = small?11.5:13;
      const width = 19+f*Array.from(note).reduce((n,c)=>n+(c.charCodeAt(0)<128?.57:1),0);
      const y = small?69:33;
      set(panel,{x:w-width-margin,y:y-13,width,height:26});
      set(message,{x:w-margin-width*.5,y:y+f*.36,'font-size':f});
      if (message.textContent!==note) message.textContent=note;
    }
  };
}
