"""Right ankle teaching ribbons. UM coordinates are the only bone surfaces.

Targets are approximate sites on the labelled side of a named bone. They
specify relationships for an illustration, not specimen footprints. Values
in the tables below are in a local medial / superior / anterior frame.
"""
import numpy as np
import trimesh
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d

from limb import check, unit, world, sweep_faces, surface, transformed

O = np.array([-60., -720., -42.])
E = np.array([[.8, 0, .6], [0, 1., 0], [-.6, 0, .8]])
LATERAL = [-1,0,0]
MEDIAL = [1,0,0]
FRONT = [0,0,1]
BACK = [0,0,-1]
MRI = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6319113/'
BANDS = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11359401/'
FOOT = 'https://www.ncbi.nlm.nih.gov/books/NBK546698/'


def inv(p):
    return np.asarray(p) @ E + O


def ank(p):
    return (p-O) @ E.T


def bone_id(i):
    return 'UM'+str(i) if isinstance(i, int) else i


def ribbon(g, controls, outward, width, thickness, ends):
    # Sweep flattened sections. Preserve a consistent superficial face when
    # rounding the malleoli and flare toward the bone footprints.
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(controls, axis=0), axis=1))]
    t = np.linspace(0, 1, max(11, 1+round(s[-1]/1.25)))
    x = CubicSpline(s, controls, bc_type='natural')(t*s[-1])
    z = unit(np.gradient(x,axis=0))
    outside = np.broadcast_to(outward, controls.shape)
    normal = unit(CubicSpline(s, outside, bc_type='natural')(t*s[-1]))
    u = unit(np.cross(normal,z))
    for i in range(1,len(u)):
        if u[i] @ u[i-1] < 0:
            u[i] *= -1
    u = unit(gaussian_filter1d(u, 1, axis=0))
    v = unit(np.cross(z,u))
    u = np.cross(v,z)
    w = np.atleast_1d(width)
    a = .5*np.interp(t,np.linspace(0,1,len(w)),w)
    b = .5*thickness*(1-.42*(2*t-1)**4)
    theta = np.arange(12)*np.pi/6
    ring = (x[:,None]+(a[:,None]*u)[:,None]*np.cos(theta)[:,None]
            +(b[:,None]*v)[:,None]*np.sin(theta)[:,None])
    # At each named attachment conform the broad ends to their own bone.
    for j,key in zip([0,-1],ends):
        if key:
            target = g.meshes[key]
            near, _, ids = trimesh.proximity.closest_point_naive(target, ring[j])
            ring[j] = .80*near + .20*ring[j] + target.face_normals[ids]*.16
    # Do not alter bone. Keep a thin display gap over the irregular cortex.
    for _ in range(4):
        prev = ring.copy()
        g.guard.clear(ring.reshape(-1,3), .34)
        delta = ring-prev
        if np.max(abs(delta)) < .04:
            break
        blend = gaussian_filter1d(delta, .9, axis=0)
        ring += .45*(blend-delta)
    g.guard.clear(ring.reshape(-1,3), .32)
    points = ring.reshape(-1,3)
    # The attachment is curved. Triangulate across its short axis instead
    # of cutting across the cortex with a fan from one edge to the other.
    cap = [[0,1,11],[5,6,7]]
    for i in range(1,5):
        cap.extend([[i,i+1,12-i],[i+1,11-i,12-i]])
    cap = np.asarray(cap)
    faces = np.vstack([sweep_faces(len(points))[:-20], cap[:,::-1], cap+len(points)-12])
    return transformed(points, faces), len(t)


def band(g, code, zh, en, angle, plates, note, strips, *, foot=False, layer='ligament'):
    pieces, runs = [], []
    ref = BANDS if layer in ('retinaculum','sheath') else FOOT if foot or layer=='bursa' else MRI
    for start,end,points,out,width,thickness in strips:
        x = world(points) if foot else inv(points)
        normal = world(np.asarray(out))-world([0,0,0]) if foot else np.array(out) @ E
        ends = [bone_id(i) for i in [start,end]]
        for j,k in zip([0,-1],ends):
            if k:
                x[j] = surface(g.meshes[k],x[j])
        m,n = ribbon(g,x,normal,width,thickness,ends)
        check(m.is_volume, 'Invalid band '+code)
        gap = []
        for j,k in zip([0,-1],ends):
            rim = m.vertices.reshape(-1,12,3)[j]
            if k:
                gap.append(round(float(trimesh.proximity.closest_point_naive(g.meshes[k],rim)[1].min()),4))
            else:
                gap.append(None)
        runs.append(dict(attachments=ends, controlsMm=x.round(3).tolist(), stations=n,
                         widthMm=width, thicknessMm=thickness, rimGapMm=gap, offsetMm=0))
        pieces.append(m)
    g.model[code] = trimesh.util.concatenate(pieces)
    g.item.append(dict(id=code, zh=zh, en=en, layer=layer, zone='foot' if foot else 'ankle',
                       angle=angle, plates=plates, kind=layer,
                       note=note, vein=False, references=[ref], runs=runs))


def joint(g):
    def one(code, zh, en, angle, plates, note, a,b,x,out,width,thick):
        band(g,'LG'+code,zh,en,angle,plates,note,[(a,b,x,out,width,thick)])

    one('ATF','距腓前韧带','Anterior talofibular ligament (ATFL)','lateral',[514],
        '外踝前缘至距骨颈外侧，保持在跟腓韧带的前上方。示合并轮廓，不指定束数。',
        3,34,[[-26,17,2],[-24,14,6],[-21,10,10],[-15,6,14]],[-.7,0,.72],[7,5.4,8],1.55)
    one('CF','跟腓韧带','Calcaneofibular ligament (CFL)','lateral',[513,514],
        '外踝尖前方起，经腓骨肌腱深面斜向后下，至跟骨外侧壁。',
        3,35,[[-31,11,-6],[-30,5,-10],[-27,-4,-18],[-24,-10,-29]],LATERAL,[5.7,4.4,6.6],1.65)
    one('PTF','距腓后韧带','Posterior talofibular ligament (PTFL)','back',[513,514],
        '外踝窝至距骨后突外侧结节附近，在下胫腓后韧带下方。',
        3,34,[[-21,16,-15],[-19,15,-20],[-15,15,-24],[-10,14,-26]],BACK,[6,5,6.8],1.55)
    one('AIT','下胫腓前韧带','Anterior inferior tibiofibular ligament (AITFL)','front',[514],
        '胫骨远端前外侧结节斜向下外，止于腓骨远端前缘。',
        2,3,[[-16,36,7],[-20,32,4],[-24,28,4],[-28,24,3]],FRONT,[7.2,6,7],1.37)
    one('PIT','下胫腓后韧带','Posterior inferior tibiofibular ligament (PITFL)','back',[513,514],
        '连结胫骨远端后缘和外踝后面。深部横束另示。',
        2,3,[[-10,34,-23],[-16,31,-22.8],[-20,28,-20.5],[-24,24,-18]],BACK,[8,6.9,7.5],1.48)
    one('TTN','三角韧带 · 胫舟部','Deltoid ligament, tibionavicular part','medial',[514],
        '内踝前丘向前下方展至足舟骨内侧，位于胫距前部浅面。',
        2,36,[[22,26,1],[25,18,8],[27,7,15],[29,-5,20],[32,-17,21]],MEDIAL,[5.8,8,11],1.42)
    one('TTC','三角韧带 · 胫跟部','Deltoid ligament, tibiocalcaneal part','medial',[514],
        '从内踝向下至跟骨载距突，位于胫骨后肌腱深层。',
        2,35,[[21,24,-4],[21,15,-5],[20,6,-6],[14,-5,-9]],MEDIAL,[6,5.6,8],1.57)
    one('TTA','三角韧带 · 胫距前部','Deltoid ligament, anterior tibiotalar part','medial',[514],
        '内踝前下缘至距骨内面前方，显示深层止点方向，存在个体差异。',
        2,34,[[17,25,1],[19,20,5],[19.5,14,9],[18,7,13]],MEDIAL,[5,6,7.2],1.7)
    one('TTP','三角韧带 · 胫距后部','Deltoid ligament, posterior tibiotalar part','medial',[514],
        '内踝后丘到距骨后内侧。此处未将浅、深层继续细分。',
        2,34,[[16,27,-13],[16,23,-15],[14,19,-17],[11,14,-20]],[.8,0,-.6],[6,8,10],1.9)
    one('TCL','距跟外侧韧带','Lateral talocalcaneal ligament','lateral',[514],
        '距骨外侧突至跟骨外侧面，跟腓韧带偏前的短束。',
        34,35,[[-22,3,-5],[-22,-3,-6],[-21,-8,-9],[-19,-16,-12]],LATERAL,[4.7,4,6.2],1.25)
    one('TCM','距跟内侧韧带','Medial talocalcaneal ligament','medial',[514],
        '距骨后突内侧至载距突后缘，邻近拇长屈肌腱沟。',
        34,35,[[10,9,-18],[11,5,-15],[12,2,-13],[12,-4,-11]],MEDIAL,[4,3.5,5],1.05)
    one('TCP','距跟后韧带','Posterior talocalcaneal ligament','back',[513,514],
        '从距骨后突向下后连至跟骨上面的后部。',
        34,35,[[-5,14,-25],[-6,12,-29],[-6,10,-33],[-6,8,-37]],BACK,[6,5,7],1.29)

    one('IO','下胫腓骨间韧带','Distal tibiofibular interosseous ligament','front',[513,514],
        '胫腓骨间膜远端增厚部。在胫骨腓切迹上方连到腓骨内面，示代表性斜束。',
        2,3,[[-17,59,-6],[-19,54,-8],[-22,48,-10]],FRONT,[8,7,8],1.21)
    one('TR','下胫腓横韧带','Inferior transverse tibiofibular ligament','back',[513,514],
        '示下胫腓后韧带深面的横束，延向踝穴后缘。与浅束之间的界线存在差异。',
        2,3,[[-6,26,-19],[-14,23,-18],[-19,22.6,-16.5],[-22,22.3,-14.8]],BACK,[3.6,3.3,3.6],.96)

    one('TCI','距跟骨间韧带','Interosseous talocalcaneal ligament','lateral',[514],
        '跗骨管内距骨沟与跟骨沟之间，示深部纤维范围，非独立分割的各束。',
        34,35,[[-6,-3,-2],[-7,-6,-2],[-8,-9,-2]],[-.8,0,.6],[4,3.5,4],1.12)


def midfoot(g):
    # Dorsal tarsal ligaments follow the oblique rays, not the tibial axis.
    up = [0,0,1]
    lat = [-.78,0,.63]
    def sheet(code,zh,en,note,strips):
        band(g,'LG'+code,zh,en,'dorsal',[514],note,strips,foot=True)

    sheet('TN','距舟背侧韧带','Dorsal talonavicular ligament',
          '从距骨颈背面跨至足舟骨背面，在伸肌腱深方。',[
              (34,36,[[17,-43,30],[18,-35,31],[19,-26,30]],up,[8,10,12],1.1)])
    sheet('BN','分歧韧带 · 跟舟部','Calcaneonavicular part of bifurcate ligament',
          '在跟骨前突上方分叉，内侧束至足舟骨外侧。与跟舟足底韧带分列。',[
              (35,36,[[1,-36,9],[1,-32,16],[3,-27,21],[5,-24,22]],lat,[4.1,3.5,5],1.24)])
    sheet('BC','分歧韧带 · 跟骰部','Calcaneocuboid part of bifurcate ligament',
          '从跟骨前突向前连至骰骨背内侧。',[
              (35,37,[[1,-36,9],[-2,-32,13],[-3,-26,15]],up,[4,3,4.2],1.15)])
    sheet('CC','跟骰背侧韧带','Dorsal calcaneocuboid ligament',
          '从跟骨前部的背外侧跨至骰骨，位于分歧韧带外侧。',[
              (35,37,[[-9,-40,1],[-12,-36,5],[-15,-27,9]],lat,[5,6.2,7],1.15)])
    sheet('VN','骰舟背侧韧带','Dorsal cuboideonavicular ligament',
          '连结舟骨外侧和骰骨背内侧，示背侧束方向。',[
              (36,37,[[6,-25,17],[3,-26,15],[-1,-26,13]],up,[3.2,2.6,3.3],.82)])
    sheet('CN','楔舟背侧韧带','Dorsal cuneonavicular ligaments',
          '足舟骨向三块楔骨发出的背侧束，沿各自的关节面分开显示。',[
              (36,38,[[26,-21,23],[26,-16,25],[26,-9,26]],up,[6.2,5.2,6],1.02),
              (36,39,[[17,-22,28],[15,-17,32],[14,-12,32]],up,[5.5,4.4,5.6],1.1),
              (36,40,[[10,-22,27],[7,-20,28],[3,-16,26]],up,[4.5,4,5.1],1.02)])
    sheet('IC','楔骨间背侧韧带','Dorsal intercuneiform ligaments',
          '连结内侧与中间、中间与外侧楔骨的两处背侧束。',[
              (38,39,[[21,-4,28],[18,-5,31],[14,-6,32]],up,4.4,.9),
              (39,40,[[10,-8,32],[7,-9,30],[2,-11,26]],up,4.4,.9)])
    sheet('CU','楔骰背侧韧带','Dorsal cuneocuboid ligament',
          '外侧楔骨背面与骰骨背面之间。',[
              (40,37,[[-4,-12,22],[-8,-13,19],[-12,-14,14]],up,5.2,.99)])
    sheet('TM','跗跖背侧韧带','Dorsal tarsometatarsal ligaments',
          '示自楔骨、骰骨到第1至5跖骨底的背侧代表束。未表示深部跖跗骨间韧带。',[
              (38,'MT1',[[25,4,26],[25,9,27],[24,15,25]],up,5.1,1.05),
              (39,'MT2',[[11,-3,31],[10,0,32],[10,4,29]],up,4.1,.91),
              (40,'MT3',[[.5,-6,25],[-2,-2,25],[-4,4,23]],up,4.8,.92),
              (37,'MT4',[[-12,-9,14],[-13,-3,16],[-15,4,15]],up,5.4,.95),
              (37,'MT5',[[-16,-18,10],[-20,-12,10],[-24,-8,8]],up,5.2,1.)])
    sheet('MM','跖骨背侧韧带','Dorsal metatarsal ligaments',
          '横连第2至5跖骨底相邻面，区别于位于跖骨头水平的跖骨深横韧带。',[
              ('MT2','MT3',[[5,8,28],[2,8,27],[-3,8,24]],up,3.8,.85),
              ('MT3','MT4',[[-8,9,21],[-11,9,19],[-15,9,16]],up,3.8,.85),
              ('MT4','MT5',[[-20,2,14],[-23,2,12],[-27,2,9]],up,3.8,.85)])
    band(g,'LGSP','跟舟足底韧带（弹簧韧带）','Plantar calcaneonavicular (spring) ligament',
         'medial',[514,515],'取载距突至舟骨跖内侧的托带，位于距骨头下方。仅示复合体的代表面。',[
             (35,36,[[23,-47,-6],[25,-39,-4],[27,-30,-1],[28,-21,3]],[.4,0,-.92],[6,9,8],1.33)],foot=True)

    # Long and short plantar ligaments are also visible from the side in
    # plate 514. The distal slip roofs the fibularis longus tendon canal.
    band(g,'LGPS','足底短韧带（跟骰足底韧带）','Short plantar ligament',
         'lateral',[514,515],'跟骨前结节至骰骨跖面，在足底长韧带深面。示跟骰关节附近的短束。',[
             (35,37,[[-5,-39,-16],[-6,-35,-14],[-7,-30,-10],[-8,-25,-10.5]],
              [0,0,-1],[5.2,4.7,6.1],1.18)],foot=True)
    band(g,'LGPL','足底长韧带','Long plantar ligament',
         'lateral',[514,515],'从跟骨跖面到骰骨粗隆，浅层越过腓骨长肌腱沟。只示一束到跖骨底的延伸。',[
             (35,37,[[-8,-46,-24],[-9,-38,-20],[-10,-29,-16],[-11,-23,-11]],
              [0,0,-1],[6.3,6.8,6],1.21),
             (None,'MT3',[[-10,-29,-16],[-7,-22,-13.2],[-6.4,-17,-12.35],[-6.35,-12,-13.35],[-6.5,-6,-8.9],[-7,2,4]],
              [0,0,-1],[2.9,2.55,3.6],.77)],foot=True)

def tunnels(g):
    # The three ends of the Y and the two limbs of the fibular sling use
    # the local malleolar frame, independent of the metatarsal frame.
    def sling(code,zh,en,angle,note,segments):
        band(g,'RT'+code,zh,en,angle,[516,517] if angle=='front' else [514,516],
             note,segments,layer='retinaculum')

    sling('ES','伸肌上支持带','Superior extensor retinaculum','front',
          '在踝上方自腓骨远端至胫骨前缘，束缚踝前伸肌腱。',[
              (3,2,[[-32,45,-3],[-33,45,8],[-24,45,19],[-10,45,26],[4,45,27],[14,45,19],[18,45,9]],
               [[-1,0,0],[-.83,0,.55],[-.54,0,.84],FRONT,FRONT,[.6,0,.8],MEDIAL],[11,14,11],.91)])
    fork = [-9,-2,39]
    sling('EI','伸肌下支持带','Inferior extensor retinaculum','front',
          '外侧柄自跟骨前外侧绕向趾长伸肌腱。上支向内踝，下支融入足内侧筋膜，后者不作骨止点。',[
              (35,None,[[-23,-14,-15],[-31,-10,1],[-34,-11,15],[-25,-7,30],fork],
               [LATERAL,LATERAL,[-.7,0,.7],[-.4,0,.92],FRONT],[7,10,11],.94),
              (None,2,[fork,[4,5,37],[17,17,32],[25,26,18],[24,31,-1]],
               [FRONT,FRONT,[.3,0,.95],[.8,0,.6],MEDIAL],[10,8,6],.91),
              (None,None,[fork,[6,-8,44],[22,-15,48],[36,-21,45],[45,-23,31],[46,-24,14]],
               [FRONT,FRONT,FRONT,[.46,0,.89],MEDIAL,MEDIAL],[9,7,9],.89)])
    sling('FL','屈肌支持带','Flexor retinaculum of ankle','medial',
          '由内踝向后下连至跟骨内侧，跨过踝管的屈肌腱、胫后血管和胫神经。未分出隔膜。',[
              (2,35,[[24,28,-4],[28,22,-13],[28,16,-25],[24,12,-36],[15,6,-46],[11,-4,-53]],
               [MEDIAL,MEDIAL,[.97,0,-.25],[.89,0,-.44],[.95,0,-.3],MEDIAL],[9,14,11],1.04)])
    sling('FS','腓骨肌上支持带','Superior fibular retinaculum','lateral',
          '从外踝后缘向后下至跟骨外侧，限制腓骨长短肌腱向前移位。跟腱旁延续纤维未单列。',[
              (3,35,[[-37,20,-8],[-44,14,-12],[-44.5,8,-20],[-38,4,-27],[-25,-1,-32]],
               [LATERAL,LATERAL,LATERAL,[-.8,0,-.6],[-.6,0,-.8]],[7,10,11],.91)])
    sling('FI','腓骨肌下支持带','Inferior fibular retinaculum','lateral',
          '在跟骨外侧跨越腓骨肌腱，示合并浅层，腓骨肌滑车附近的细隔未独立重建。',[
              (35,35,[[-22,-19,-9],[-28.3,-17,1.6],[-31,-20,6.7],[-39,-22,5],[-39,-22,-12],[-32,-20,-19],[-22,-19,-22]],
               [[-.6,0,.8],[-.35,0,.94],[-.75,0,.66],LATERAL,LATERAL,[-.7,0,-.7],[-.6,0,-.8]],[2.7,5.4,5],.8)])

def sleeves(g):
    # Show an opened segment of the envelope. A hollow crescent section
    # follows the actual tendon vertices, with a viewing window on its deep
    # side. No additional tendon solid is used.
    for code,zh,en,host,low,high,normal,angle,extra in [
            ('TA','胫骨前肌腱鞘','Tibialis anterior','TNTA',-18,32,[.32,.05,1],'front',''),
            ('EH','拇长伸肌腱鞘','Extensor hallucis longus','TNEH',-25,6,[.1,0,1],'front',''),
            ('ED','趾长伸肌腱鞘（主干段）','Extensor digitorum longus',
             'TNED',0,16,FRONT,'front','仅画长伸肌腱主干处的开窗段，第三腓骨肌腱共鞘区未作完整环形封闭。'),
            ('TP','胫骨后肌腱鞘','Tibialis posterior','TNTP',-13,26,[1,0,-.25],'medial',''),
            ('FD','趾长屈肌腱鞘','Flexor digitorum longus','TNFD',-12,31,[.85,0,-.53],'medial',''),
            ('FH','拇长屈肌腱鞘','Flexor hallucis longus','TNFH',-13,24,[.5,0,-.87],'medial',''),
            ('PL','腓骨长肌腱鞘','Fibularis longus','TNPL',-35,-4,LATERAL,'lateral','仅示外踝下的分鞘段。'),
            ('PB','腓骨短肌腱鞘','Fibularis brevis','TNPB',-32,-4,LATERAL,'lateral','仅示外踝下的分鞘段。')]:
        run = next(p for p in g.item if p['id']==host)['runs'][0]
        rings = g.model[host].vertices[:run['stations']*12].reshape(-1,12,3)
        y = ank(rings.mean(1))[:,1]
        lo,hi = np.flatnonzero((y>low)&(y<high))[[0,-1]]
        if run.get('muscle'):
            lo = max(lo,3)
        rings = rings[lo:hi+1]
        x = rings.mean(1)
        # Resample the rim at fractional angular positions around the host
        # ellipse. Roll the open window gradually as the tendon turns.
        a,b = rings[:,0]-x, rings[:,3]-x
        towards = np.array(normal) @ E
        roll = np.unwrap(np.arctan2(b@towards,a@towards))
        arc = np.linspace(-1.63,1.63,10)
        theta = gaussian_filter1d(roll,1)[:,None]+np.r_[arc,arc[::-1]]
        offset = a[:,None]*np.cos(theta)[:,:,None]+b[:,None]*np.sin(theta)[:,:,None]
        edge = np.r_[np.full(10,.47), np.full(10,.22)]
        v = x[:,None]+offset+unit(offset)*edge[None,:,None]
        n = len(v)
        indices = []
        for j in range(20):
            k = (j+1)%20
            for i in range(n-1):
                m = i*20
                indices.extend([[m+j,m+k,m+j+20],[m+k,m+k+20,m+j+20]])
        cap = []
        for i in range(9):
            cap.extend([[i,i+1,19-i],[i+1,18-i,19-i]])
        mesh = transformed(v.reshape(-1,3), np.vstack([indices, np.array(cap)[:,::-1], np.array(cap)+20*(n-1)]))
        check(mesh.is_volume, 'Invalid sheath '+code)
        g.model['SH'+code] = mesh
        spec = dict(host=host, rings=[int(lo),int(hi)], controlsMm=x[[0,-1]].round(3).tolist(),
                    stations=n, offsetMm=0, wallMm=.25)
        g.item.append(dict(id='SH'+code, zh=zh, en=en+' tendon sheath (opened)', layer='sheath',
                           zone='ankle', angle=angle, plates=[516,517] if angle=='front' else [516],
                           kind='sheath', vein=False, note=extra+'沿肌腱显示腱鞘浅壁的一段，深面开窗。范围、厚度和间隔为示意。',
                           references=[BANDS,FOOT], runs=[spec]))



def bursae(g):
    # Collapsed pouches, not fluid volumes. The two heel silhouettes follow
    # the opposite surfaces of the Achilles. No acquired bursa is assumed
    # to be present in the source subject.
    for key,zh,en,side,targets,width,depth,normal,note in [
            ('BUML','外踝皮下囊','Subcutaneous bursa of lateral malleolus','lateral',
             [[-39.9,19,-1.8],[-39.9,16,-2.6],[-38.6,13,-3.6],[-37.7,10,-4.3]],
             [.6,5.8,6.1,5,.6],.74,LATERAL,'示外踝突出部浅面的潜在囊区，与后方腓骨肌腱鞘分开。'),
            ('BUMM','内踝皮下囊','Subcutaneous bursa of medial malleolus','medial',
             [[26.7,32,-1.8],[27.3,29,-2],[26.7,26,-2.4],[26,23,-1.7]],
             [.6,6.6,7.6,6.1,.6],.72,MEDIAL,'示内踝表面与皮下之间的潜在囊区。'),
            ('BUCS','跟骨皮下囊','Subcutaneous calcaneal bursa','back',
             [[-15,5,-65.7],[-15,1,-67.9],[-15,-3,-68.8],[-15,-7,-68.9],[-15,-10,-68]],
             [.7,8.2,11.2,9,.7],1.02,BACK,'跟腱止点浅面的皮下囊区，在跟腱后方。'),
            ('BUCR','跟腱下囊（跟骨后囊）','Retrocalcaneal bursa','lateral',
             [[-16,21,-45.9],[-16,19,-47],[-16,17,-48.6],[-16,15.8,-50]],
             [.6,5.8,6.3,5.4,.6],.72,[0,.7,-.7],'跟骨后上部和跟腱前面之间。示深面间隙，非滑囊积液。')]:
        band(g,key,zh,en,side,[516],note+'仅作薄层位置示意，大小和发育程度可有个体差异。',
             [(None,None,targets,normal,width,depth)],layer='bursa')


def ankle(g):
    from limb_dorsal import dorsal, tendon_joins
    joint(g)
    midfoot(g)
    tunnels(g)
    bursae(g)
    tendon_joins(g)
    # Common sheath before the distal subdivisions. Render only the
    # superficial wall over the two adjacent tendons, deep to the sling.
    band(g,'SHPC','腓骨肌总腱鞘','Common fibular tendon sheath (opened)','lateral',[516],
         '沿外踝后下方两腱并行处示共同腱鞘的外侧壁，远侧分鞘另示。深面开窗。',[
             (None,None,[[-41.4,10,-14.6],[-42.6,6,-12.9],[-42.5,1,-11.5],[-41.3,-3,-10.5]],
              LATERAL,[11.5,12.7,12],.44)],layer='sheath')
    g.item[-1].update(hosts=['TNPL','TNPB'])
    sleeves(g)
    dorsal(g)
