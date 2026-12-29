import {cannulatedSet} from './anatomy-fracture-screws.mjs';

// Each interval owns both its entry and its withdrawal. The other channel
// stays pinned until its own screw is seated, including during lateral ORIF.
const steps=[
  ['drill',0,.30],['gauge',.30,.47],['screw',.47,.85],['withdraw',.85,1]
];
const clamp=x=>Math.min(1,Math.max(0,x));
const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const smooth=x=>clamp(x)**2*(3-2*clamp(x));
const title={wire:'克氏针 · 临时固定',drill:'空心钻 · 沿针进退',gauge:'测深尺 · 示意',
  screw:'空心钉 · 六角驱动',withdraw:'退出导针'};

export function ankleSystem(spec) {
  // Aim the scale slot towards the anteromedial teaching view.
  const {root,lanes,place,perform}=cannulatedSet(spec,'UM2',2,spec.scale,[.8,0,.7]);
  root.name='medial-ankle-screws';
  const midpoint=blend(lanes[0].at(lanes[0].length*.27),lanes[1].at(lanes[1].length*.27),.5);
  function update(stage,fraction,index='all') {
    if (!['idle','mediaPin','hold','mediaScrew','locked'].includes(stage) || !Number.isFinite(fraction)) {
      throw Error('Invalid medial ankle phase');
    }
    let t=clamp(fraction);
    if (stage==='mediaPin' && index==='all') {
      index=Math.min(1,Math.floor(t*2));
      t=2*t-index;
    }
    if ((stage==='mediaPin' || stage==='mediaScrew') && index!==0 && index!==1) {
      throw Error('Unknown medial guide axis');
    }
    let phase='idle';
    if (stage==='mediaPin') phase='wire';
    if (stage==='mediaScrew') {
      const [key,start,end]=steps.find(([,,hi])=>t<hi) || steps.at(-1);
      phase=key;
      t=(t-start)/(end-start);
    }
    root.visible=stage!=='idle';
    lanes.forEach((lane,i)=>{
      for (const child of lane.base.children) child.visible=false;
      if (stage==='hold' || (stage==='mediaPin' && i<index) ||
          (stage==='mediaScrew' && (i>index || i===index && phase!=='withdraw'))) {
        place(lane.wire,lane.length);
      }
      if (stage==='locked' || (stage==='mediaScrew' && (i<index || i===index && phase==='withdraw'))) {
        place(lane.screw,lane.length);
      }
    });
    if (phase==='idle') {
      root.updateMatrixWorld(true);
      const labels=stage==='locked'
        ? [['内踝空心钉',lanes[0].at(-lanes[0].seat-2.3),'right',.65,null,'#f1c791']] : [];
      return {labels,tools:stage==='locked' ? '内踝固定示意' : '',focus:midpoint.slice()};
    }
    const {labels,focus}=perform(phase,t,index);
    // At shot cuts return to the same overview. The camera follows the
    // work zone without chasing the handpiece during each tool change.
    const follow=smooth(t/.25)*smooth((1-t)/.22);
    const target=phase==='gauge' ? lanes[index].at(-25) : focus;
    // At the exact transition frame an approaching tool is still outside.
    const show=phase==='withdraw' || t>0;
    return {labels:show ? labels : [],tools:title[phase],focus:blend(midpoint,target,follow*.72)};
  }
  update('idle',0);
  return {root,update};
}
