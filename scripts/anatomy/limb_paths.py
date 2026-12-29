"""Right limb teaching paths. Coordinates in mm in the UM pose.
All paths are illustrative. See the individual Netter plate/relationship
fields and docs/anatomy-foot. No image tracing or patient measurements.
"""
import numpy as np


def tendons(g):
    def tendon(k, zh, en, plates, note, runs, angle='dorsal', knee=False):
        g.draw('TN'+k, zh, en, 'tendon', 'knee' if knee else 'foot', angle, plates,
               note, runs, foot=not knee)

    pin = g.anchor

    def at(i, y, dorsal, shift=0, gap=2):
        # Surface envelope of a ray at an actual metatarsal or phalangeal
        # station. Follow top and sole independently, including toe elevation.
        p = np.vstack(g.pins[i])
        q = p[np.abs(p[:, 1]-y) < 4]
        if not len(q):
            q = p[np.argsort(abs(p[:, 1]-y))[:12]]
        return [q[:, 0].mean()+shift, y, q[:, 2].max()+gap if dorsal else q[:, 2].min()-gap]

    def tip(i, dorsal, middle=False):
        a = g.pins[i][-2 if middle else -1]
        y = a[:, 1].min()+2
        return pin('PH'+str(i+1)+('2' if middle else '3'), at(i, y, dorsal))

    def cross(i, up, gap=2):
        pts = g.pins[i][0]
        return at(i, pts[:, 1].max()-4, up, gap=gap)

    tendon('TA', '胫骨前肌腱', 'Tibialis anterior tendon', [502, 516, 517],
           '接续胫骨前肌标签，示内侧楔骨和第1跖骨底两束。', [
               ([pin('UM30', [36, -86, 39]), [36, -73, 36], [36, -60, 35], [39, -46, 34],
                 [40, -30, 27], [38, -17, 19], [36, -9, 13], [36, -4, 10], pin('UM38', [36, 0, 6])], [2.8, 3.1, 3.5, 3], .50),
               ([[36, -4, 10], [36, 5, 6], pin('MT1', [35, 12, 5])], [2, 2.6], .56)], 'medial')
    tendon('TP', '胫骨后肌腱足舟骨支', 'Tibialis posterior tendon, navicular attachment', [502, 516, 523],
           '仅示主束到足舟骨粗隆附近，不推断全部分支。', [
               ([pin('UM58', [45, -80, 0]), [44, -71, -1], [41, -62, -3], [39, -46, -4],
                 [37, -32, -3], [35, -23, 0], pin('UM36', [36, -19, 2])], [2, 2.6, 3.2], .59)], 'medial')
    tendon('PL', '腓骨长肌腱', 'Fibularis longus tendon', [502, 506, 516, 523],
           '从外踝后绕入骰骨下方，斜越足底至第1跖骨底。', [
               ([pin('UM31', [-2, -90, -7]), [-10, -91, -3], [-17, -81, -2], [-21, -57, -8],
                 [-23, -33, -9], [-15, -18, -10], [-4, -10, -7], [4, -6, -5], [12, 2, -4.9], [17, 6, -4.9], pin('MT1', [21, 8, -3])],
                [2.6, 2.4, 2.15, 2.3], .49)], 'plantar')
    tendon('PB', '腓骨短肌腱（外踝以下）', 'Fibularis brevis tendon, distal segment', [502, 506, 516, 517],
           '在腓骨长肌腱前方绕过外踝，至第5跖骨粗隆。源包无独立肌腹。', [
               ([[-10, -90, 7], [-16, -83, 6], [-20, -70, 5], [-24, -41, 1],
                 pin('MT5', [-30, -14, -1])], [2.1, 2.3, 3.2], .6)], 'lateral')
    tendon('FT', '第三腓骨肌腱末段', 'Fibularis tertius tendon, distal course', [502, 506, 518],
           '示常见的足背外侧走行至第5跖骨底。个体可缺如。', [
               ([[2, -64, 28], [-7, -49, 30], [-15, -35, 32], [-25, -24, 27],
                 [-30, -16, 19], [-30, -10, 12], pin('MT5', [-32, -5, 10])], [1.7, 2.4], .48)])
    tendon('EH', '拇长伸肌腱', 'Extensor hallucis longus tendon', [502, 507, 517, 518],
           '位于足背动脉内侧，沿拇趾背面至远节趾骨底。', [
               ([pin('UM59', [23, -48, 34]), [24, -41, 34], [25, -29, 36], [26, -5, 32], at(0, 14, True),
                 at(0, 37, True), cross(0, True), at(0, 82, True), at(0, 96, True), tip(0, True)],
                [2.5, 2.1, 1.9, 2.5], .43)])
    tendon('FH', '拇长屈肌腱', 'Flexor hallucis longus tendon', [505, 516, 521, 522],
           '内踝后最靠后，经载距突下方，在两籽骨之间通向拇趾远节底。图谱中牵开拇展肌以显示两籽骨间的走行。', [
               ([pin('UM60', [29, -95, -12]), [29, -83, -15], [29, -64, -11], [26, -48, -10],
                 [23, -34, -7], [22, -22, -3], [19, -6, -1], [14, 12, .6], [16, 27, 2.6],
                 [20, 37, 2.9], [25.5, 46, 1.2], [28.6, 53, -6], [29, 58, -8.2],
                 at(0, 74, False), at(0, 90, False), tip(0, False)], [2.5, 2.6, 1.96, 2.1], .7)], 'plantar')

    ext, flex, short, edb = [], [], [], []
    for i in range(1, 5):
        mt, prox, mid, _ = g.pins[i]
        a, b, c = (p[:, 1].max() for p in (mt, prox, mid))
        dorsal = cross(i, True)
        middle = at(i, b-2, True, gap=1.6)
        # Fan superficial to the short extensor, not through its belly.
        fan = [[10,-12,39], [1,-12,38], [-6,-12,36], [-15,-12,32]][i-1]
        start = [[6,9,35], [-5,9,31], [-14,9,29], [-24,9,27]][i-1]
        trunk = [[10, -47, 35], [10+(2.5-i)*1.7, -42, 35], [12-4*i, -29, 41.3-i*.8],
                 fan, start, at(i, 29, True, gap=4.9), dorsal, at(i, (a+b)*.5, True), middle, tip(i, True, True)]
        ext.append((trunk, [1.6, 1.4, 1.9, 1.25], .47))
        # Lateral slips of the digital expansion reunite at the distal base.
        for side in [-1, 1]:
            ext.append(([trunk[-3], at(i, b, True, side*2.6, 1.1),
                         at(i, (b+c)*.5, True, side*2, 1.6), tip(i, True)], [.8, .92, .64], .53))
        p1 = [12, -4, -9.6]
        flex.append(([p1, [19-i*10, 12, -6-i*.8], at(i, 43 if i < 4 else 36, False, gap=4),
                      cross(i, False), at(i, (a+b)*.5, False), at(i, b, False), tip(i, False)],
                     [1.7, 1.55, 1.1, 1.45], .64))
        if i < 4:
            edb.append(([pin('UM64', [[-12,13,27],[-18,16,24],[-24,12,19]][i-1]),
                         at(i, 29, True, -5.3, 1.45), at(i, a-14, True, -4.65, 1.9), at(i, a-7, True, -3.3, 2.2), dorsal], [1.35, 1.15, .83], .45))
        root = pin('UM65', [[2,34,-12],[-3,36,-14],[-9,35,-16],[-12,29,-17]][i-1])
        fork = at(i, a+1, False, gap=7.4)
        track = [at(i, a-12, False, gap=7.3), fork]
        start = [[2,44,-5],[-7,44,-5],[-17,43,-6],[-24,35,-12]][i-1]
        short.append(([root, start, *track], [1.75, 1.44], .54))
        for side in [-1, 1]:
            end = pin('PH'+str(i+1)+'2', at(i, (b+c)*.5, False, side*4, -.4))
            short.append(([fork, at(i, a+6, False, side*2.9, 5), at(i, (a+b)*.5+2, False, side*3.2, 2.55), end], [.98, .72], .65))
    tendon('ED', '趾长伸肌腱与趾背腱膜', 'Extensor digitorum longus tendons and expansions',
           [502, 507, 517, 518], '足背第2至5趾四束。中束至中节，两侧束汇向远节。', [
               ([pin('UM32', [7, -71, 31]), [10, -57, 33], [10, -47, 35]], [3.4, 2.9, 2.3], .5)]+ext)
    tendon('FD', '趾长屈肌腱', 'Flexor digitorum longus tendons', [505, 516, 520, 521],
           '经内踝后方，足底越过拇长屈肌腱浅面，分四束穿过短屈肌腱裂隙至远节。', [
               ([pin('UM61', [55.4, -118, 10.4]), [52.5, -111, 5], [48, -98, 1], [44, -86, -5], [39, -69, -8],
                 [34, -48, -7], [25, -32, -11.5], [16, -18, -9], [12, -4, -9.6]], [1.32, 2.3, 2.5, 3.4], .64)]+flex, 'plantar')
    tendon('FB', '趾短屈肌腱', 'Flexor digitorum brevis tendons', [520, 521],
           '示四束分叉绕过长屈肌腱，止于第2至5趾中节。小趾支可有变异。', short, 'plantar')
    tendon('EB', '趾短伸肌腱', 'Extensor digitorum brevis tendons', [517, 518],
           '第2至4趾外侧汇入相应长伸肌腱。', edb)
    tendon('HB', '拇短伸肌腱', 'Extensor hallucis brevis tendon', [517, 518],
           '从趾短伸肌内侧部走向拇趾近节底。', [
               ([pin('UM64', [3, -5, 32]), [11, 4, 34], [13, 14, 31], [19, 40, 25], [23, 64, 20],
                 pin('PH11', [23, 73, 19])], [1.7, 1.3, 1.8], .51)])
    # Only the distal insertions, as verified on the medial/lateral sesamoids.
    # Do not label the sesamophalangeal ligaments as part of these tendons.
    tendon('HF', '拇短屈肌腱（内、外侧束）', 'Flexor hallucis brevis tendons at sesamoids',
           [520, 522], '示末段两束分别贴近内、外侧籽骨跖面。未补造肌腹或把籽趾韧带算作肌腱。', [
               ([[34, 33, -18], [34, 42, -17], [34, 51, -14.1], pin('SE1', [34, 57, -10])], [1.9, 2.55, 2.7], .44),
               ([[18, 35, -16.5], [21, 43, -14], [22, 51, -11], pin('SE2', [22, 57, -10])], [1.7, 2.4, 2.9], .45)], 'plantar')
    for k, label, en, m, start, via, target in [
            ('AH', '拇展肌腱', 'Abductor hallucis tendon', 'UM63', [38, 50, -8], [42, 59, -3], [40, 74, 6]),
            ('AM', '小趾展肌腱', 'Abductor digiti minimi tendon', 'UM62', [-44, 35, 0], [-45, 48, 3], [-44, 55, 9])]:
        tendon(k, label, en, [520, 521], '沿足缘接近相应近节趾骨底。',
               [([pin(m, start), via, pin('PH11' if k == 'AH' else 'PH51', target)], [2.1, 2.7], .63)], 'plantar')
    # Knee landmarks on the right UM model in the original world frame.
    def link(i, j, route, size):
        a, *via, b = route
        return [pin('UM'+str(i), a, False), *via, pin('UM'+str(j), b, False)], size, .57

    tendon('BF', '股二头肌腱', 'Biceps femoris tendon', [489, 493, 494, 502, 506],
           '长短头在后外侧会合至腓骨头，未将止点扩大成整片外侧副韧带。', [
               link(15, 3, [[-67,-275,-66], [-76,-301,-70], [-88,-332,-62], [-94,-352,-55]], [4, 4.5, 5]),
               link(16, 3, [[-90,-327,-55], [-91,-339,-57], [-92,-352,-58]], [3.2, 3.9])], 'lateral', True)
    tendon('SM', '半膜肌腱（直接束）', 'Semimembranosus tendon', [489, 494, 495, 502],
           '自半膜肌至胫骨内侧髁后面，主要示直接止束。', [
               link(24, 2, [[-19,-316,-58], [-21,-331,-55], [-27,-344,-46], [-32,-350,-42]], [5, 4, 6])], 'back', True)
    tendon('PO', '腘肌腱', 'Popliteus tendon', [494, 495, 502], '由腘肌向上外至股骨外侧髁腘肌沟附近。', [
        link(28, 1, [[-66,-354,-59], [-71,-346,-58], [-77,-337,-52], [-82,-334,-44], [-86,-328,-36], [-86,-319,-25]], [2.4, 2.5])], 'lateral', True)
    for k, name, en, src, path, width in [
            ('SA', '缝匠肌腱', 'Sartorius', 23, [[-5,-319,-34], [-10,-338,-31], [-17,-355,-20], [-27,-367,-11], [-39,-375,-7]], 4.2),
            ('GR', '股薄肌腱', 'Gracilis', 22, [[-5,-286,-49], [-6,-315,-43], [-13,-340,-37], [-21,-363,-24], [-39,-381,-9]], 2.2),
            ('ST', '半腱肌腱', 'Semitendinosus', 25, [[-24,-261,-70], [-15,-294,-65], [-11,-324,-54], [-17,-350,-41], [-26,-372,-26], [-39,-388,-11]], 2.5)]:
        tendon(k, name, en+' tendon', [487, 489, 493, 494, 502],
               '鹅足组成之一，绕至胫骨上段内侧。', [link(src, 2, path, [width, width, width*1.45])], 'medial', True)


def circulation(g, ft, world):
    # Coarse waypoints anchored in the registered frame. Shared named branch
    # origins indicate teaching relationships, not observed vessel lumina.

    def route(key, zh, en, zone, angle, plates, note, segments):
        nerve = key.startswith('NR')
        g.draw(key, zh, en, 'nerve' if nerve else 'vessel', zone, angle, plates, note,
               [(p, width, .85 if nerve else 1.) for p, width in segments],
               foot=zone == 'foot', vein=key.startswith('VE'))

    def arc(k, zh, en, zone, angle, plates, note, pts, size):
        route(k, zh, en, zone, angle, plates, note, [(pts, size)])

    def parallel(path, offset):
        return np.asarray(path)+np.array(offset)

    # Femoral triangle, adductor canal, hiatus and popliteal fossa.
    fa = [[8,75,41], [6,43,43], [5,12,41], [7,-45,33], [6,-84,22], [2,-122,11],
          [-5,-170,-5], [-14,-209,-18], [-26,-246,-27]]
    pa = [fa[-1], [-39,-277,-37], [-47,-304,-53], [-52,-330,-57],
          [-56,-350,-59], [-61,-370,-57]]
    pt = [pa[-1], [-61,-393,-58], [-59,-421,-61], [-54,-466,-65],
          [-49,-521,-70], [-44,-576,-68], [-41,-631,-62], [-38,-667,-59], world([39,-88,-10])]
    ant = [pa[-1], [-74,-378,-51], [-82,-390,-40], [-80,-418,-33],
           [-77,-475,-40], [-74,-540,-42], [-73,-615,-38],
           [-67,-668,-27], [-66,-688,-22], world([20,-50,36])]
    fib = [pt[1], [-71,-419,-70], [-73,-461,-74], [-71,-525,-76],
           [-71,-590,-75], [-70,-645,-72], [-72,-684,-76]]
    arc('ARFA', '股动脉', 'Femoral artery', 'thigh', 'front', [487,488,499],
        '经股三角进入收肌管，于收肌腱裂孔附近转至膝后。', fa, [3.9,3.45,3.1])
    arc('ARPF', '股深动脉', 'Deep femoral artery', 'thigh', 'front', [488,489,499],
        '自股动脉近段向后下行，示大腿深部主干。', [fa[2], [-8,-8,18], [-16,-49,0],
         [-21,-103,-12], [-24,-162,-20], [-30,-208,-22]], [2.5,2,1.05])
    route('ARCF', '旋股内、外侧动脉', 'Medial and lateral circumflex femoral arteries',
          'hip', 'front', [488,489,499], '股深动脉近段的典型分支，起源有变异。示绕向股骨近端的不同方向。', [
              ([[-8,-8,18], [-23,7,24], [-46,22,25], [-66,31,17], [-80,44,0], [-76,58,-11]], [1.9,1.05]),
              ([[-8,-8,18], [-4,5,-3], [-4,20,-29], [-14,28,-50], [-37,37,-58], [-59,44,-53]], [1.75,.9])])
    arc('ARPA', '腘动脉', 'Popliteal artery', 'knee', 'back', [489,499,505,509],
        '腘窝深层，在腘静脉和胫神经前方，远侧示分叉。', pa, [3.15,2.8])
    route('ARGN', '膝上、下内外侧动脉', 'Superior and inferior genicular arteries',
          'knee', 'front', [499,509], '示四支绕行两髁的主要路径，未推定个体的吻合口。', [
              ([pa[1],[-21,-281,-38],[-13,-293,-18],[-21,-298,6],[-36,-300,18]], [1.25,.65]),
              ([pa[1],[-67,-283,-43],[-87,-290,-36],[-94,-299,-4],[-81,-298,18]], [1.3,.7]),
              ([pa[4],[-31,-354,-54],[-20,-353,-32],[-24,-351,-9],[-41,-352,0]], [1.18,.57]),
              ([pa[4],[-82,-348,-57],[-95,-344,-35],[-93,-347,-7],[-74,-350,6]], [1.12,.6])])
    arc('ARGD', '膝降动脉', 'Descending genicular artery', 'knee', 'medial', [488,499,509],
        '从收肌管远端沿膝内侧下行。', [fa[7],[-10,-239,-17],[-11,-271,-10],[-13,-299,1],[-23,-319,8]], [1.4,.65])
    arc('ARAT', '胫前动脉', 'Anterior tibial artery', 'calf', 'front', [505,508,509,510],
        '由骨间膜上方开口到小腿前区，远端在踝前延为足背动脉。', ant, [2.04,1.75,1.48])
    arc('ARPT', '胫后动脉', 'Posterior tibial artery', 'calf', 'back', [505,509,510,516],
        '小腿后深部主干，内踝后经屈肌支持带深面至足底。', pt, [2.27,1.98,1.64])
    arc('ARFI', '腓动脉', 'Fibular artery', 'calf', 'back', [505,509,510],
        '沿腓骨内后侧下行，示常见起源及远端跟支方向。', fib, [1.68,1.42,1.05])
    route('ARMA', '踝前内、外侧动脉', 'Anterior medial and lateral malleolar arteries',
          'foot', 'dorsal', [508,509,518], '胫前动脉远段向两踝的分支。', [
              ([ft(ant[-2]),[43,-74,26],[48,-75,14]], [.94,.62]),
              ([ft(ant[-2]),[18,-73,30],[3,-76,23],[-10,-76,16]], [.95,.64])])
    dp = [[20,-50,36], [20,-32,36], [18,-13,36], [16,5,33], [15,21,31], [14,32,27]]
    mp = [[39,-88,-10], [38,-68,-14], [38,-47,-13], [38,-25,-11],
          [39,-2,-8], [42,23,-5], [44,51,-5]]
    lp = [mp[0], mp[1], [26,-51,-17], [16,-37,-22], [8,-29,-21.4], [-2,-21,-18],
          [-10,-12,-15], [-16,1,-15], [-20,12,-15], [-24,21,-14]]
    bow = [lp[-1],[-19,26,-8],[-6,28,-4],[5,29,-2],[14,29,-2]]
    arch = [dp[3], [5,7,36],[-7,12,30],[-16,17,27.8],[-28,12,23.8]]
    arc('ARDP', '足背动脉', 'Dorsalis pedis artery', 'foot', 'dorsal', [508,509,517,518],
        '踝前接胫前动脉，沿拇长伸肌腱外侧至第1跖骨间隙近端。', dp, [1.49,1.31,1.03])
    arc('ARAC', '弓状动脉', 'Arcuate artery', 'foot', 'dorsal', [509,518,523],
        '示横过跖骨底的常见型，供血构型存在变异。', arch, [1.08,.83])
    arc('ARLT', '跗外侧动脉', 'Lateral tarsal artery', 'foot', 'dorsal', [509,517,518],
        '由足背动脉外行至跗骨外侧。', [dp[1], [7,-31,32], [-9,-32,25], [-19,-28,13], [-27,-18,5]], [1.12,.62])
    route('ARMT', '跗内侧动脉', 'Medial tarsal arteries', 'foot', 'dorsal', [517,518],
          '由足背动脉向足内侧缘发出的跗支，支数有变异。', [
              ([dp[1], [29,-32,33], [37,-31,26], [41,-34,16]], [.95,.56]),
              ([dp[2], [28,-14,31], [35,-12,24], [40,-10,17]], [.78,.47])])
    arc('ARFP', '腓动脉穿支', 'Perforating branch of fibular artery', 'foot', 'dorsal', [506,517,518],
        '从小腿远段经骨间膜向踝前外侧，未假定与踝网的吻合口。', [
            ft(fib[5]), ft([-68,-648,-62]), ft([-75,-654,-54]), ft([-82,-665,-44]),
            ft([-85,-679,-41]), [-5,-76,26]], [1.16,.88,.59])
    arc('ARMC', '胫后动脉跟内侧支', 'Medial calcaneal branches of posterior tibial artery',
        'foot', 'medial', [516,520,522], '由内踝后方转向足跟内侧。仅示代表分支。', [
            mp[0], [43,-85,-16], [34,-83,-25], [28,-81,-32], [23,-75,-44], [17,-72,-53]], [1.02,.6])
    arc('ARLC', '腓动脉跟外侧支', 'Lateral calcaneal branches of fibular artery',
        'foot', 'lateral', [516,522], '由外踝后方至足跟外侧，示代表分支。', [
            ft(fib[-1]), [-4,-100,-9], [-13,-91,-20], [-17,-77,-33], [-15,-68,-45]], [1.07,.62])
    arc('ARMP', '足底内侧动脉', 'Medial plantar artery', 'foot', 'plantar', [505,516,520,521],
        '从内踝后方向内侧足弓下方延伸。', mp, [1.46,1.12,.82])
    arc('ARLP', '足底外侧动脉', 'Lateral plantar artery', 'foot', 'plantar', [505,520,521,523],
        '自内踝后斜向第5跖骨底附近，转向深部。图谱中牵开足底肌以显示肌间走行。', lp[1:], [1.52,1.45,1.25])
    arc('ARDA', '足底深弓', 'Deep plantar arch', 'foot', 'plantar', [509,522,523],
        '外侧动脉向内转行，位于屈肌腱深面。', bow, [1.25,1.05])
    arc('ARDB', '足底深支', 'Deep plantar branch', 'foot', 'plantar', [509,518,523],
        '足背动脉经第1跖骨间隙转至足底深弓。', [dp[5],[14,32,16],[14,31,5],bow[-1]], [1.05,.95])
    # Each pair of interdigital branches diverges towards neighbouring digits.
    centres = []
    for i, ray in enumerate(g.pins):
        centres.append([p.mean(0) for p in ray])

    # Keep separate depths and lateral offsets in each interspace.
    arterial = [[15,73,2],[-4,71,6],[-16.8,63,4],[-30,53,2]]
    neural = [[17,72,-.5],[-2,70,3.8],[-14.8,62,1.8],[-28,53,-.6]]
    venule = [[12.4,72,-2],[-6,69,2],[-19,61,0],[-32,51,-2]]
    dorsal = []
    for j in range(4):
        p, q = centres[j:j+2]
        web = (p[1]+q[1])*.5
        web[1] = min(p[1][1], q[1][1])-5
        web[2] += 9
        origin = dp[-1] if j == 0 else arch[j]
        middle = [[14,49,26],[-4,41,26],[-17,38,21],[-31,29,14]][j]
        dorsal.append(([origin, middle, web],[.83,.59]))
        for side, toe in [(1,p),(-1,q)]:
            end = toe[-1] + [-side*(5 if toe is centres[0] else 3.2),0,5.1]
            elbow = toe[1] + [-side*(9 if toe is centres[0] else 4.7),5,7]
            dorsal.append(([web, elbow, end],[.55,.34]))
    route('ARDM', '足背跖动脉与趾背动脉', 'Dorsal metatarsal and digital arteries', 'foot', 'dorsal',
          [509,517,518,523], '示第一间隙和弓状动脉向各趾间隙延伸的主支，末梢仅示方向。', dorsal)
    route('ARPM', '足底跖动脉与趾底总动脉', 'Plantar metatarsal and common digital arteries', 'foot', 'plantar',
          [520,521,522,523], '由深弓向四个趾间隙延伸，接相邻趾的固有动脉。', [
              ([bow[4-j], mid, arterial[j]], [.83,.59]) for j,mid in enumerate(
                  [[15,49,-4],[-3,45,-2],[-15,43,-5],[-29,36,-7]])])

    # Deep veins are single representative tracks. Do not invent paired
    # channels, valves, perforators or confluence variants in this specimen.
    fv = parallel(fa, [5,0,-4])
    pv = parallel(pa, [-1,0,-6])
    fv[-1] = pv[0]
    vt = parallel(pt, [-3,0,-3])
    vt[0] = pv[-1]
    va = parallel(ant, [-4,0,-2])
    va[0] = pv[-1]
    va[1] += [2,0,2]
    vf = parallel(fib, [3,0,-2])
    vf[0] = vt[1]
    for k, zh, en, zone, angle, p, radius, refs in [
            ('VEFV','股静脉','Femoral','thigh','front',fv,3.8,[487,488]),
            ('VEPV','腘静脉','Popliteal','knee','back',pv,3.35,[489,505]),
            ('VETA','胫前静脉','Anterior tibial','calf','front',va,1.55,[508,510]),
            ('VETP','胫后静脉','Posterior tibial','calf','back',vt,1.67,[505,510,516]),
            ('VEFI','腓静脉','Fibular','calf','back',vf,1.25,[505,510])]:
        arc(k, zh, en+' vein', zone, angle, refs, '沿相应动脉附近示深静脉回流。伴行静脉只示代表路径，不代表实际支数。', p, radius)
    venous = [[45,41,13], [34,54,24], [16,58,28], [2,56,30], [-13,51,31],
              [-29,44,26], [-40,37,18], [-46,24,10]]
    arc('VEDA','足背静脉弓','Dorsal venous arch','foot','dorsal',[470,471],
        '足背浅静脉向两侧边缘静脉汇集。', venous, [1.05,1.31,1.16])
    arc('VEMM','足内侧缘静脉','Medial marginal vein','foot','medial',[470],
        '接足背静脉弓内侧端，行向内踝前方。', [venous[0],[46,31,11],[45,19,11],[44,-13,13],[46,-38,17],[50,-69,14]], 1.42)
    arc('VELM','足外侧缘静脉','Lateral marginal vein','foot','lateral',[470,471],
        '经足外缘走向外踝后方。', [venous[-1],[-46,17,7],[-42,2,4],[-34,-25,2],[-25,-53,-3],[-17,-85,-1]], 1.27)
    arc('VEGS','大隐静脉','Great saphenous vein','whole','medial',[470,471,487],
        '内踝前、小腿内侧、膝内后方及大腿内侧，近端汇向股静脉。', [
            world([50,-69,14]),[-33,-655,-34],[-26,-589,-46],[-13,-502,-53],[-5,-436,-49],
            [-11,-385,-47],[-9,-345,-48],[3,-299,-41],[13,-241,-34],[28,-165,-19],
            [42,-90,8],[39,-31,21],[31,0,34],fv[1]], [1.45,1.7,1.9,2.1,2.6])
    arc('VESS','小隐静脉','Small saphenous vein','calf','back',[470,471,489],
        '外踝后方经小腿后面上行，近端示汇入腘静脉的常见形式。', [
            world([-17,-85,-1]),[-81,-662,-90],[-75,-600,-97],[-67,-533,-104],
            [-62,-461,-110],[-58,-409,-106],[-54,-373,-96],[-54,-337,-82],pv[3]], [1.17,1.62,1.96])
    route('VEDG','趾背静脉与足背跖静脉','Dorsal digital and metatarsal veins','foot','dorsal',
          [470], '足趾背面浅静脉回流方向。', [
              ([venous[j+1], c[1]+[1,0,12.3], c[-1]+[1,0,6.8]], [.96,.49]) for j,c in enumerate(centres)]+[
              ([c[-1]+[1,0,6.8], c[-1]+[sign*(4.5 if j == 0 else 2.8),2,5.6],
                c[-1]+[sign*(7 if j == 0 else 3.2),5 if j == 0 else 3.2,3.9]], [.43,.21])
              for j,c in enumerate(centres) for sign in (-1,1)])

    # Deep return. Separate reference for the veins, not a claim that
    # individual paired channels are shown on an arterial dissection plate.
    vroot = ft(vt[-1])
    branch = [36,-72,-20]
    ven_sole = [[-26,19,-18],[-17,22,-10],[-6,24,-5],[6,24,-3],[13,25,-4]]
    evidence = '示一条代表路径，伴行支数和交通存在变异。'
    arc('VEMP','足底内侧静脉','Medial plantar vein','foot','plantar',[516,521],
        '沿足内侧向内踝后回流至胫后静脉。'+evidence, [
          [46,56,-8],[45,44,-9],[44,23,-9],[41,0,-11],[41,-35,-15],[42,-59,-22],branch,[33,-84,-14],vroot], [.23,.99,1.18,1.35,1.48])
    arc('VELP','足底外侧静脉','Lateral plantar vein','foot','plantar',[516,521,523],
        '从足底深静脉弓外侧向内踝后回流。'+evidence, [
          ven_sole[0],[-20,3,-16],[-16,-11,-14],[-6,-22,-17],[4,-31,-23.5],
          [14,-41,-26.1],[26,-55,-18],branch], [1.28,1.62,1.55])
    arc('VEPD','足底深静脉弓','Deep plantar venous arch','foot','plantar',[522,523],
        '位于足底跖骨近端深层，示向足底外侧静脉回流的常见形式。', ven_sole, [1.28,.92])
    route('VEPM','足底跖静脉','Plantar metatarsal veins','foot','plantar',[522,523],
          '示趾间隙近端向足底深静脉弓的回流方向。'+evidence, [
              ([venule[j], q, ven_sole[4-j]], [.57,.84]) for j,q in enumerate(
                  [[11,53,-7],[-6,45,-5],[-18,43,-7],[-32,37,-11]])])

    # Neural trunks and typical terminal regions. A cut end at the top of
    # the UM field does not specify a root level or motor innervation.
    sciatic = [[-12,88,-68],[-28,62,-72],[-33,36,-70],[-32,0,-64],
               [-31,-67,-66],[-35,-125,-64],[-37,-182,-56],[-43,-228,-58]]
    tn = [sciatic[-1],[-46,-263,-56],[-50,-302,-71],[-51,-332,-73],[-55,-371,-69],
          [-57,-413,-70],[-51,-475,-73],[-44,-550,-74],[-40,-607,-71],[-35,-647,-68],
          [-33,-675,-64], world([37,-87,-14])]
    common = [sciatic[-1],[-60,-262,-65],[-73,-294,-72],[-85,-330,-70],
              [-95,-353,-67],[-100,-372,-56],[-99,-390,-41]]
    deep = [common[-1],[-90,-405,-33],[-83,-441,-33],[-79,-504,-42],[-76,-570,-43],
            [-71,-636,-36],[-69,-682,-20],world([17,-50,38])]
    sup = [common[-1],[-104,-430,-50],[-104,-480,-56],[-95,-547,-54],
           [-94,-591,-46],[-89,-653,-32],world([9,-59,36])]
    sural = [[-51,-332,-73],[-58,-367,-94],[-60,-407,-101],[-62,-461,-106],
             [-67,-512,-100],[-73,-560,-95],[-76,-620,-94],[-80,-681,-85],world([-16,-98,-7]),world([-19,-86,-8])]
    arc('NRSC', '坐骨神经', 'Sciatic nerve', 'thigh', 'back', [489,490,528,529],
        '沿梨状肌下方至大腿后区，示向胫神经与腓总神经的典型分叉，分叉高度可变。', sciatic, [5.3,5,4.55])
    arc('NRTI','胫神经','Tibial nerve','calf','back',[489,505,510,516,528],
        '腘窝内位于血管浅面，向下经小腿后区和内踝后方。', tn, [3.32,2.75,2.11,1.85])
    arc('NRCF','腓总神经','Common fibular nerve','knee','lateral',[489,505,506,529],
        '顺股二头肌腱内缘靠近腓骨头后外侧，绕腓骨颈分支。', common, [2.84,2.4,2.05])
    arc('NRDF','腓深神经','Deep fibular nerve','calf','front',[508,510,517,529],
        '伴胫前动脉在前区下行，经踝前到足背。', deep, [1.6,1.31,.98])
    arc('NRSF','腓浅神经','Superficial fibular nerve','calf','lateral',[506,507,510,517,529],
        '小腿外侧区向远端转浅，足背分为内侧和中间支。', sup, [1.71,1.4,1.15])
    arc('NRSU','腓肠神经与腓肠内侧皮神经','Medial sural cutaneous and sural nerve','calf','back',
        [471,505,528,529], '示近段内侧皮支与远段腓肠神经，伴小隐静脉下行。交通支组合存在变异。', sural, [1.29,1.38,1.04])
    arc('NRLC','腓肠外侧皮神经与交通支','Lateral sural cutaneous nerve and communicating branch',
        'calf','back',[471,529], '由腓总神经近段向小腿后外侧，示与内侧支会合的一种路径。',
        [common[3],[-96,-389,-89],[-94,-431,-99],[-78,-474,-104],sural[4]], [1.17,.93])
    fem = [[-2,103,25],[-6,62,38],[-5,30,40],[-5,-9,37]]
    arc('NRFE','股神经','Femoral nerve','hip','front',[487,488,525],
        '位于近端股动脉外侧。图示至大腿前区的主干。', fem, [3.12,2.58])
    route('NRQU','股神经肌支','Femoral nerve muscular branches','thigh','front',[487,488,525],
          '示向股四头肌的代表性分布方向。', [
              ([fem[-1],[-18,-32,35],[-35,-67,46],[-40,-115,38]], [1.65,.86]),
              ([fem[-1],[-32,-32,26],[-59,-52,18],[-82,-100,10]], [1.5,.82]),
              ([fem[-1],[-2,-76,25],[-10,-134,21],[-17,-196,17]], [1.48,.75])])
    arc('NRSN','隐神经','Saphenous nerve','whole','medial',[470,487,488,525],
        '由收肌管移向膝内侧，在小腿内侧伴大隐静脉下行。', [
            fem[-1],[0,-64,27],[4,-125,11],[3,-178,-6],[-2,-237,-14],[3,-289,-23],
            [-5,-339,-29],[-12,-386,-29],[-8,-451,-37],[-16,-527,-41],[-30,-615,-42],
            [-34,-667,-34],world([48,-60,15]),world([43,-14,11])], [1.62,1.29,.87])
    arc('NROB','闭孔神经','Obturator nerve','hip','front',[488,526],
        '闭孔管附近向大腿内侧区延伸的代表性路径。', [[28,66,3],[23,42,17],[22,22,19],[18,-21,18],[8,-75,7]], [1.92,1.24])
    arc('NRLF','股外侧皮神经','Lateral femoral cutaneous nerve','thigh','front',[470,487,525],
        '髂前上棘附近向大腿前外侧下行。', [[-43,122,37],[-53,77,42],[-65,13,49],[-84,-56,42],[-93,-114,27],[-91,-186,21]], [1.31,.72])
    arc('NRPC','股后皮神经','Posterior femoral cutaneous nerve','thigh','back',[471,489,490],
        '循臀大肌深面下降，在大腿后侧转浅。', [[-13,61,-72],[-12,1,-81],[-20,-62,-92],[-25,-133,-90],[-31,-206,-81],[-42,-266,-74]], [1.5,.77])
    medial_edge, lateral_edge = [41,66,-7], [-47,51,-3]
    arc('NRMP','足底内侧神经','Medial plantar nerve','foot','plantar',[516,520,521,528],
        '内踝后分支，向足底内侧及内侧趾间隙分布。', [[37,-87,-14],[40,-79,-18],[38,-64,-18.6],[34,-46,-14],
        [33,-33,-9],[24,-23,-10.4],[15,-12,-13],[13,-6,-12],[11.7,8,-12],[12,19,-13],[18,26,-22],[26,40,-19],[29,51,-15],medial_edge], [1.42,1.18,.75])
    arc('NRLP','足底外侧神经','Lateral plantar nerve','foot','plantar',[516,520,521,528],
        '向足底外侧斜行，分浅、深支。图谱中牵开足底肌以显示肌间走行。', [[38,-64,-18.6],[32,-54,-15],[24,-45,-15],[17,-32,-18],
        [9,-25,-19],[0,-18,-19.3],[-9,-8,-17],[-13,3,-17],[-19,20,-19],[-35,35,-13],[-45,42,-7],lateral_edge], [1.42,1.14,.73])
    arc('NRLB','足底外侧神经深支','Deep branch of lateral plantar nerve','foot','plantar',[522,523,528],
        '沿足底深弓的深层分支方向。', [[-19,20,-19],[-16,29,-12.7],[-11,33,-10],[-6,35,-6.1],[3,37,-6.4],[10,34,-6.5]], [1.04,.66])
    roots = [[12,19,-13],[7,20,-10],[-5,21,-8],[-19,20,-19]]
    route('NRPD','趾底总神经','Common plantar digital nerves',
          'foot','plantar',[520,521,528], '前三个间隙示足底内侧神经来支，第4间隙示足底外侧神经来支。', [
              ([roots[j], mid, neural[j]], [.84,.62]) for j,mid in enumerate(
                  [[13,43,-6],[-3,44,-4],[-13,41,-5],[-26,39,-10]])]+[
              ([[11.7,8,-12],roots[1]], [.98,.83]), ([[11.7,8,-12],[4,14,-9],roots[2]], [.95,.82])])
    from limb_digits import terminal_routes
    terminal_routes(g, route, arterial, venule, neural, [(mp[-1], medial_edge), (lp[-1], lateral_edge)])
    arc('NRMC','胫神经跟内侧支','Medial calcaneal branch of tibial nerve','foot','medial',[516,520,528],
        '胫神经在内踝后发出至足跟内侧，起源高度和数目可变。', [
            ft(tn[-2]),[38,-93,-17],[28,-88,-29],[23,-83,-41],[14,-80,-54]], [1.01,.53])
    arc('NRLA','腓肠神经跟外侧支','Lateral calcaneal branch of sural nerve','foot','lateral',[516,522,528],
        '腓肠神经在外踝后方发至足跟外侧的皮支。', [
            ft(sural[-1]),[-17,-80,-15],[-19,-71,-28],[-18,-63,-41]], [.94,.5])
    arc('NRDL','腓深神经足背外侧支','Lateral terminal branch of deep fibular nerve','foot','dorsal',[517,518,529],
        '从踝前移向足背外侧的趾短伸肌区域。', [
            ft(deep[-1]),[5,-43,41],[-6,-39,37],[-17,-30,27],[-18,-19,21]], [1.06,.69])
    route('NRDD','腓深神经足背内侧支','Medial terminal branch of deep fibular nerve','foot','dorsal',[517,518,529],
        '伴足背动脉到第1趾间隙，分向拇趾外侧及第2趾内侧。', [
            ([[17,-50,38],[17,-26,38],[15,5,35],[14,33,31],[15,56,26],[14,77,21]], [.97,.64]),
            ([[14,77,21],[17,89,18],[21,107,17]], [.55,.26]),
            ([[14,77,21],[9,88,24],[6,109,27]], [.54,.24])])
    route('NRDC','足背内侧与中间皮神经','Medial and intermediate dorsal cutaneous nerves',
          'foot','dorsal',[470,507,517,529], '腓浅神经的主要足背分支。第1趾间隙另由腓深神经示意。', [
              ([[9,-59,36],[18,-36,41],[29,-8,36],[36,35,29],[40,74,19],[35,103,19]], [1.09,.45]),
              ([[9,-59,36],[1,-28,39],[-7,8,36],[-15,44,27],[-19,84,23]], [1.06,.55]),
              ([[1,-28,39],[-14,-4,28],[-24,23,22],[-32,62,21],[-32,77,22],[-29,93,23]], [.8,.48]),
              ([[18,-36,41],[10,0,40],[-2,48,31],[-5,81,26]], [.84,.51]),
              ([[-5,81,26],[-3,97,27],[-3,110,26]],[.52,.24]),
              ([[-5,81,26],[-8,96,24],[-9,107,27]],[.52,.24]),
              ([[-19,84,23],[-17,95,25],[-14,106,26]],[.47,.22]),
              ([[-19,84,23],[-21,90,23],[-23,96,24]],[.46,.21]),
              ([[-32,62,19],[-35,70,21],[-38,79,22]],[.43,.23])])
    arc('NRLD','足背外侧皮神经','Lateral dorsal cutaneous nerve','foot','lateral',[470,471,528],
        '腓肠神经经外踝后延至足外缘及小趾外侧。', [[-19,-86,-8],[-27,-60,-6],[-34,-32,-2],
        [-40,3,1],[-46,40,11],[-46,67,18],[-44,81,18]], [1.05,.52])
