"""Teaching paths over the right ankle and dorsum.

Use named ring connections and local corridors in the UM frame. Illustrative
courses only. Arterial anastomoses, foot veins, nerve territories and tendon
expansions vary. The surfaces are independent of the original segmentation.
"""
import numpy as np
import trimesh
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d

from limb import Guard, check, ft, world, sweep
from limb_ankle import inv, ank

FOOT = 'https://www.ncbi.nlm.nih.gov/books/NBK546698/'
VEIN = 'https://www.ncbi.nlm.nih.gov/books/NBK542295/'
NERVE = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2772271/'
ARTERY = 'https://www.ncbi.nlm.nih.gov/books/NBK560912/'


def line(g, key, index=0):
    runs = next(p for p in g.item if p['id']==key)['runs']
    pos = sum(r['stations'] for r in runs[:index])
    return g.model[key].vertices.reshape(-1,12,3)[pos:pos+runs[index]['stations']].mean(1)


class Courses:
    """Route from deep to superficial. Keep neighbouring systems separate."""

    def __init__(self, g):
        self.g = g
        self.info = {p['id']:p for p in g.item}
        self.barriers = [g.um[k] for k in (30,31,32,58,59,60,61,64,67)]
        self.barriers += [m for k,m in g.model.items() if k.startswith(('SH','RT','LG','BU'))
                          or k in 'TNTA TNTP TNPL TNPB TNFT TNED TNEH TNHB TNEB TNFD TNFH TNTC'.split()]
        self.added = []
        self.freeze()

    def freeze(self):
        self.barriers.extend(self.g.model[k] for k in self.added)
        self.added.clear()
        self.guard = Guard(self.barriers)

    def pin(self,key,run=0,at=-1,near=None):
        pts = line(self.g,key,run)
        if near is not None:
            at = int(np.linalg.norm(pts-near,axis=1).argmin())
        return (key,run,at,pts[at])

    def space(self,x,r,locked):
        # Relax only the ankle / foot corridor. Do not displace centreline
        # junctions or extend a rendered branch beyond an actual target.
        hold = (ank(x)[:,1] > 75)
        hold[locked] = True
        origin = x.copy()
        for _ in range(18):
            a,n = self.guard.closest(x,k=28)
            delta = x-a
            dist = np.linalg.norm(delta,axis=1)
            # Close to a thin ligament, the nearest triangle can be an edge
            # with a back-facing normal even though the point is outside.
            sign = np.where(self.guard.ray.contains_points(x),-1.,1.)
            gap = np.where(dist<4.8, np.maximum(0,r+.45-dist*sign), 0)
            gap[hold] = 0
            if gap.max() < .015:
                break
            direction = np.where((dist>1e-5)[:,None],delta*sign[:,None]/np.maximum(dist,1e-6)[:,None],n)
            dx = direction*gap[:,None]
            x += .32*dx+.68*gaussian_filter1d(dx,.78,axis=0)
            x[:] = origin+gaussian_filter1d(x-origin,.42,axis=0)
            self.g.guard.clear(x,r+.33)
            x[hold] = origin[hold]
        return round(float(np.linalg.norm(x-origin,axis=1).max()),3)

    def put(self,key,segments,description=None):
        g = self.g
        if description:
            zh,en,angle,plates,note = description
            vein = key.startswith('VE')
            layer = 'nerve' if key.startswith('NR') else 'vessel'
            p = dict(id=key, zh=zh, en=en, layer=layer, zone='foot', angle=angle, plates=plates,
                     kind='course', note=note, vein=vein,
                     references=[VEIN if vein else NERVE if layer=='nerve' else ARTERY, FOOT])
            self.info[key] = p
            g.item.append(p)
        else:
            p = self.info[key]
        audit, objects = [], []
        for points,profile in segments:
            joins = []
            pts = []
            for j,a in enumerate(points):
                if isinstance(a,tuple):
                    parent,run,ring,pt = a
                    joins.append(dict(at=0 if j==0 else -1, parent=parent, run=run, ring=ring))
                    pts.append(pt)
                else:
                    pts.append(a)
            controls = np.array(pts)
            s = np.r_[0,np.cumsum(np.linalg.norm(np.diff(controls,axis=0),axis=1))]
            check(np.diff(s).min()>.05,key+' coincident controls')
            t = np.linspace(0,1,max(8,round(s[-1]/(3.7 if s[-1]>200 else 1.65))+1))
            x = CubicSpline(s,controls,bc_type='natural')(t*s[-1])
            profile = np.atleast_1d(profile)
            r = np.interp(t,np.linspace(0,1,len(profile)),profile)
            correction = g.guard.clear(x,r+.41)
            for link in joins:
                x[link['at']] = controls[link['at']]
            delta = self.space(x,r,[j['at'] for j in joins])
            m = sweep(x,r,.87,True)
            check(m.is_volume,key+' invalid volume')
            audit.append(dict(controlsMm=controls.round(3).tolist(), stations=len(x),
                              offsetMm=round(float(correction),3), spacingMm=delta,
                              radiiMm=profile.tolist(), aspect=.87, joins=joins,
                              endMm=x[[0,-1]].round(3).tolist()))
            objects.append(m)
        p['runs'] = audit
        g.model[key] = trimesh.util.concatenate(objects)
        self.added.append(key)

    def lower(self,key,points,keep,first=False):
        # Replace only the distal guides of a long pre-existing course.
        run = self.info[key]['runs'][0]
        old = list(np.asarray(run['controlsMm']))
        profile = run['radiiMm']
        new = points+old[keep:] if first else old[:-keep]+points
        self.put(key,[(new,profile)])


def tendon_joins(g):
    # Medial continuation to the first cuneiform, one of several known
    # accessory insertion patterns. No new muscle belly is fabricated.
    p = line(g,'TNTP')[-4]
    anchor = g.anchor('UM38',[33,-8,.2])
    g.draw('TNTC','胫骨后肌腱 · 内侧楔骨束','Tibialis posterior, medial cuneiform slip',
           'tendon','foot','medial',[514,515,516,523],
           '从胫骨后肌腱主束向内侧楔骨跖面延续的一种附着型，附加止点存在变异。',[
               ([ft(p),[36,-18,-.3],[35,-13,-.8],anchor],[1.2,1.56,1.83],.47)],foot=True)
    g.item[-1]['references'] = ['https://pmc.ncbi.nlm.nih.gov/articles/PMC7236122/',
                                'https://pmc.ncbi.nlm.nih.gov/articles/PMC8466387/']

    # Join at a sampled ring on the destination, not the nearest guide
    # point. Bend only the last few stations; retain the muscle pins.
    for child, i, parent, j, at in [
            ('TNEB',0,'TNED',1,-1), ('TNEB',1,'TNED',4,-1), ('TNEB',2,'TNED',7,-1),
            ('TNTA',1,'TNTA',0,0), ('TNTC',0,'TNTP',0,0)]:
        info = next(p for p in g.item if p['id']==child)
        run = info['runs'][i]
        centre = line(g,child,i)
        host = line(g,parent,j)
        ring = int(np.linalg.norm(host-centre[at],axis=1).argmin())
        diff = host[ring]-centre[at]
        check(np.linalg.norm(diff)<1.7,child+' junction')
        offset = sum(r['stations'] for r in info['runs'][:i])
        data = g.model[child].vertices.reshape(-1,12,3)
        ids = offset + (np.arange(4) if at==0 else len(centre)-1-np.arange(4))
        data[ids] += diff[None,None,:]*np.array([1,.76,.29,.06])[:,None,None]
        run['endMm'][at] = host[ring].round(3).tolist()
        run['joins'] = [dict(at=at,parent=parent,run=j,ring=ring)]
        run['snapMm'] = round(float(np.linalg.norm(diff)),3)


def dorsal(g):
    c = Courses(g)
    pin,put,lower = c.pin,c.put,c.lower
    a,f = inv,world
    lower('ARAT',[a([-4,65,20]),a([-1,43,21]),a([2,30,22]),a([1,16,26]),f([20,-50,36])],3)
    lower('ARFI',[a([-25,77,-20]),a([-23,52,-21]),a([-22,37,-23])],2)
    lower('ARPT',[a([5,79,-28]),a([9,53,-28]),pin('ARMP',at=0)],2)
    put('ARDP',[([pin('ARAT'),f([19,-33,38]),f([18,-13,39]),f([16,5,36]),f([15,21,32]),f([14,32,27])],[1.49,1.31,1.03])])
    put('ARMA',[
        ([pin('ARAT',near=a([2,30,22])),a([10,32,14]),a([21,33,8]),a([24,36,1])],[.98,.58]),
        ([pin('ARAT',near=a([2,30,22])),a([-2,24,15]),a([-11,22,13]),a([-18,20,10]),a([-26,15,6]),a([-35,13,2])],[.95,.48])])
    put('ARFP',[([pin('ARFI',near=a([-25,77,-20])),a([-19,71,-11]),a([-19,66,0]),
                   a([-20,55,10]),a([-29,40,12]),a([-30,19,7])],[1.14,.78,.51])])
    put('ARLC',[([pin('ARFI'),a([-22,23,-26]),a([-25,11,-33]),a([-32,-3,-43]),a([-30,-16,-51])],[1.07,.6])])
    put('ARMC',[([pin('ARPT',near=a([9,41,-29])),a([14,32,-32]),a([17,26,-38]),a([17,19,-44]),a([13,10,-51]),a([11,1,-55]),a([8,-10,-58])],[1.02,.6])])
    put('ARMT',[
        ([pin('ARDP',near=f([19,-33,38])),f([23,-32,32]),f([29,-32,27]),f([33,-30,21]),f([35,-33,12]),f([37,-35,7])],[.94,.56]),
        ([pin('ARDP',near=f([18,-13,39])),f([21,-13,32]),f([27,-12,29]),f([35,-11,24]),f([41,-10,17])],[.78,.47])])
    put('ARLT',[([pin('ARDP',near=f([19,-33,38])),f([14,-30,33]),f([8,-30,28]),f([3,-30,23]),f([-5,-30,20]),f([-10,-26,15]),f([-14,-24,13]),f([-19,-20,9]),f([-25,-17,6])],[.71,.57,.44])])
    put('ARAC',[([pin('ARDP',near=f([16,5,36])),f([5,7,37]),f([-8,8,33]),f([-17,11,30]),f([-28,12,28])],[1.08,.83])])
    put('ARDB',[([pin('ARDP'),f([14,32,16]),f([14,31,5]),pin('ARDA')],[1.05,.95])])

    # Toe supply on the two free borders does not come from a fifth web.
    # First metatarsal artery supplies a medial hallucal twig. The lateral
    # margin receives a variable lateral tarsal contribution.
    web = [[15,76,23],[-4,73,26],[-17,68,22],[-31,60,22]]
    ax = [[14,49,26],[-4,41,26],[-17,38,21],[-31,29,14]]
    put('ARDM',[([pin('ARDP') if j==0 else pin('ARAC',near=f(near)),f(ax[j]),f(web[j])],[.83,.57])
                 for j,near in enumerate([[14,32,27],[5,7,37],[-8,8,33],[-17,11,30]])])
    c.info['ARDM'].update(zh='足背跖动脉',en='Dorsal metatarsal arteries',
                           note='第1支示足背动脉直接来支，第2至4支示源于弓状动脉的一型。按趾点选末支。')
    # In the first space the deep plantar branch is already present.
    # Show proximal and distal communicating routes in spaces 2 through 4.
    for k,zh,en,sites in [
            ('ARPC','跖间后穿支','Proximal perforating branches',[(0,22,15),(-14.9,28,15),(-24,22,6)]),
            ('ARPD','跖间前穿支','Distal perforating branches',[(-3.5,53,15),(-16,48,15),(-28,40,11)])]:
        bridges = []
        for i,(x,y,z) in enumerate(sites,1):
            p = pin('ARDA',near=f([x,y,-4])) if k=='ARPC' else pin('ARPM',i,near=f([x,y,3]))
            q = pin('ARDM',i,near=f([x,y,z+13]))
            bridges.append(([p,f([x,y,z-5]),f([x,y,z+4]),q],[.48,.41,.36]))
        put(k,bridges,(zh,en,'dorsal',[518,523],
            '示第2至4跖骨间隙中足底与足背动脉的交通方向，取一种常见构型。数量、吻合口和血流方向未经测量。'))
    digits(c,'AR')
    # Branches of the plantar digital arteries turn around the distal
    # phalanges toward the nail folds. Leave the terminal plexus open.
    tips = []
    for digit,ray in enumerate(g.pins,1):
        toe = ray[-1]
        x,y,z = toe.mean(0)
        half = .5*np.ptp(toe,axis=0)
        for side,index in [(1,0),(-1,1)]:
            base = pin('ARD'+str(digit),index,near=f([x+side*half[0],y,z-half[2]]))
            around = x+side*(half[0]+.92)
            tips.append(([base,f([around,y-.24*half[1],z-1.2]),
                          f([around,y-.21*half[1],z+1.3]),f([x+side*.59*half[0],y+.18*half[1],toe[:,2].max()+1.16])],
                         [.32,.25,.12]))
    put('ARPN',tips,('趾底固有动脉的趾背支','Dorsal branches of proper plantar digital arteries',
        'dorsal',[517,518,523],'从趾底各侧绕向远节背面，与足背跖动脉来支分开。仅示甲周方向，末梢血管网未分割。'))
    c.freeze()

    lower('VETA',[a([-8,65,20]),a([-5,44,24]),a([-2,29,26]),a([-1,12,30])],3)
    lower('VEFI',[a([-22,78,-12]),a([-22,64,-14]),a([-21,49,-16]),a([-21,34,-20])],2)
    lower('VETP',[a([2,79,-32]),a([5,53,-32]),pin('VEMP')],2)
    lower('VEGS',[a([29,22,6]),a([27,44,1]),a([26,65,-4])],2,True)
    lower('VESS',[a([-46,6,-18]),a([-46,37,-19]),a([-48,64,-22])],2,True)
    # Leave the proximal plantar confluence and its distal tributaries in place.
    lower('VEMP',[a([14,12,-34]),a([7.6,21,-33]),a([5,25,-32]),pin('VETP')],3)
    put('VEDP',[([f([13,29,30]),f([15,9,37]),f([16,-10,41]),f([15,-34,40]),pin('VETA')],[.73,.95,1.09])],
        ('足背深静脉','Deep dorsal veins of foot','dorsal',[508,517,518],
         '沿足背动脉邻近示向胫前静脉的深部回流方向。仅示一条伴行通路，图号用于核对附近动脉。'))
    put('VEDA',[([f(p) for p in [[45,41,13],[34,54,24],[16,58,28],[2,56,30],[-13,51,31],
                                  [-29,44,26],[-40,37,18],[-46,24,10]]],[1.05,1.31,1.16])])
    put('VEMM',[([pin('VEDA',at=0),f([47,31,11]),f([48,19,11]),f([49,-13,13]),
                  f([52,-38,18]),pin('VEGS',at=0)],[1.2,1.42])])
    put('VELM',[([pin('VEDA'),f([-46,17,7]),f([-43,2,4]),f([-38,-25,2]),
                  a([-47,-18,-7]),a([-46,-5,-12]),pin('VESS',at=0)],[1.19,1.27])])
    put('VEDG',[([f(p),pin('VEDA',near=f(q))],[.65,.87]) for p,q in zip(
        [[14,79,26],[-5,75,29],[-17,71,27],[-30,61,25]],[[16,58,28],[2,56,30],[-13,51,31],[-29,44,26]])])
    c.info['VEDG'].update(zh='足背跖静脉',en='Dorsal metatarsal veins',
                          note='示四个趾间隙的浅回流通道，分别注入足背静脉弓。', references=[VEIN])
    digits(c,'VE')
    c.freeze()

    lower('NRTI',[a([7,72,-37]),a([11,45,-36]),pin('NRMP',at=0)],3)
    lower('NRDF',[a([-8,85,19]),a([-7,48,23]),a([-5,24,25]),a([0,7,30])],3)
    lower('NRSF',[a([-18,68,26]),a([-17,44,30]),a([-14,25,31]),a([-10,11,40])],2)
    lower('NRSN',[a([26,73,-12]),a([30,45,-5]),a([32,24,2]),a([42,-2,12]),a([52,-21,23])],3)
    lower('NRSU',[a([-43,68,-30]),a([-47,40,-28]),a([-46,17,-28]),a([-46,4,-25])],3)
    put('NRMC',[([pin('NRTI',near=a([11,45,-36])),a([8,31,-39]),a([6,18,-47]),
                  a([4,5,-55]),a([1,-5,-61])],[1.0,.46])])
    put('NRLA',[([pin('NRSU'),a([-42,-5,-30]),a([-36,-17,-37]),a([-29,-27,-45])],[.93,.44])])
    put('NRLD',[([pin('NRSU'),a([-45,-10,-18]),a([-41,-25,-9]),f([-39,-28,-4]),f([-43,2,1]),
                  f([-46,40,11]),f([-46,57,17])],[1.02,.61])])
    put('NRDL',[([pin('NRDF'),a([-8,2,29]),a([-14,-6,28]),a([-23,-14,23]),a([-28,-25,16])],[.98,.69])])
    put('NRDD',[([pin('NRDF'),f([15,-28,40]),f([14,7,38]),f([14,33,31]),f([14,55,27]),f([14,76,20])],[.96,.61])])
    c.info['NRDD'].update(note='与足背动脉伴行至第1趾间隙，远端分叉见拇趾及第2趾的趾背支。')
    put('NRDC',[([pin('NRSF'),a([6,-3,49]),f([31,-8,44]),f([38,35,31]),f([41,73,18])],[1.09,.56]),
                 ([pin('NRSF'),a([-14,-10,45]),f([-7,8,39]),f([-15,44,27]),f([-17,73,26])],[1.06,.59])])
    c.info['NRDC'].update(note='腓浅神经在踝前浅层分为足背内侧与中间皮神经。第1趾间隙另示腓深神经。')
    put('NRCW',[([pin('NRDC',0,near=a([6,-3,49])),f([9,-1,44]),f([-2,48,31]),f([-5,77,24])],[.85,.53]),
                 ([pin('NRDC',1,near=a([-14,-10,45])),f([-16,0,35]),f([-26,24,25]),f([-33,60,21])],[.8,.44])],
        ('足背皮神经 · 第2、4间隙支','Dorsal cutaneous branches to the second and fourth webs','dorsal',
         [517,518,529],'从内侧、中间皮神经向第2、4趾间隙的代表分支。足背感觉分布有变异。'))
    digits(c,'NR')
    # The lateral motor branch terminates at the exposed connected EDB belly.
    origin = pin('NRDL',near=f([-13,-46,25]))
    target = g.anchor('UM64',origin[-1],False)
    t = np.linspace(0,1,8)
    x = origin[-1]+t[:,None]*(target-origin[-1])
    m = sweep(x,.52-.38*t,.89,True)
    check(m.is_volume,'Deep fibular motor branch')
    g.model['NRMB'] = m
    g.item.append(dict(id='NRMB', zh='腓深神经 · 趾短伸肌支', en='Motor branch to extensor digitorum brevis',
                       layer='nerve',zone='foot',angle='dorsal',kind='course',vein=False,plates=[517,518,529],
                       note='自腓深神经外侧终支到牵开后的趾短伸肌表面。示意入肌方向，未测定运动点。',
                       references=[NERVE,FOOT], motorTarget='UM64',
                       runs=[dict(stations=8, controlsMm=x[[0,-1]].round(3).tolist(), offsetMm=0,
                                  radiiMm=[.52,.14], aspect=.89,
                                  joins=[dict(at=0,parent=origin[0],run=0,ring=origin[2])])]))


def digits(c, prefix):
    # Derive a separate distal frame from each registered phalanx pair.
    # The first web receives the medial terminal deep fibular branch.
    g = c.g
    venous = prefix=='VE'
    stems = dict(AR=[c.pin('ARDM',i) for i in range(4)],
                 VE=[c.pin('VEDG',i,0) for i in range(4)] if venous else [])
    if prefix=='NR':
        stems['NR'] = [c.pin('NRDD'),c.pin('NRCW'),c.pin('NRDC',1),c.pin('NRCW',1)]
    names = ['拇趾','第2趾','第3趾','第4趾','第5趾']
    english = ['hallux','second toe','third toe','fourth toe','fifth toe']
    for i,ray in enumerate(g.pins):
        base,end = ray[1],ray[-1]
        a,b = base.mean(0),end.mean(0)
        half = np.ptp(end,axis=0)*.5
        routes = []
        for side,j in ((1,i-1),(-1,i)):
            if j in range(4):
                origin = stems[prefix][j]
                stem = [origin]
                parent = ['足背跖动脉','足背跖静脉',
                          ['腓深神经','足背内侧皮神经','足背中间皮神经','足背中间皮神经'][j]][['AR','VE','NR'].index(prefix)]
            elif prefix=='AR':
                if j<0:
                    stem = [c.pin('ARDM',0,near=world([14,54,25])),world([24,58,24]),world([38,68,20])]
                    parent = '第1足背跖动脉'
                else:
                    stem = [c.pin('ARLT'),world([-34,-9,6]),world([-39,10,11]),world([-44,39,14])]
                    parent = '跗外侧动脉'
            elif prefix=='NR':
                stem = [c.pin('NRDC') if j<0 else c.pin('NRLD')]
                parent = '足背内侧皮神经' if j<0 else '腓肠神经的足背外侧皮支'
            else:
                stem = [c.pin('VEMM' if j<0 else 'VELM',at=0)]
                if j<0:
                    stem.append(world([46,64,16]))
                parent = '足内侧缘静脉' if j<0 else '足外侧缘静脉'
            if side==1:
                medial = parent
            # Dorsal territories end around the interphalangeal region;
            # periungual branches from the sole remain separately labelled.
            sx,sz = {'AR':(.81,.8),'VE':(.48,3.1),'NR':(1.12,-.48)}[prefix]
            x = a[0]+side*np.ptp(base[:,0])*.42*sx
            if prefix=='AR' and i==2 and side<0:
                x -= 2
            elbow = world([x, a[1]+4, base[:,2].max()+sz+1.1])
            distal = world([b[0]+side*half[0]*sx, b[1]-half[1]*(.83 if prefix=='NR' else .25),
                            end[:,2].max()+sz])
            taper = [.57,.41,.18] if not venous else [.19,.42,.62]
            path = stem+[elbow,distal]
            routes.append((path[::-1] if venous else path,taper))
        kind = {'AR':'动脉','VE':'静脉','NR':'神经'}[prefix]
        en = {'AR':'arteries','VE':'veins','NR':'nerves'}[prefix]
        note = ('由两侧趾背静脉向近端汇流。内侧至'+medial+'，外侧至'+parent+'。' if venous else
                '示内侧来自'+medial+'、外侧来自'+parent+'的一型。')
        c.put(prefix+'X'+str(i+1),routes,(names[i]+'趾背'+kind,'Dorsal digital '+en+' of '+english[i],
              'dorsal',[470,471] if venous else [517,518,529] if prefix=='NR' else [509,517,518],
              note+'末端仅示走向，未推定吻合或个体边界。'))
        c.info[prefix+'X'+str(i+1)]['dorsalDigit'] = i+1
