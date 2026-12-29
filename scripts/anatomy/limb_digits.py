"""Right plantar digital territories. Original illustrations, not resolved lumina.

The web stems are shared, but each toe has separate meshes for the medial
and lateral margins of its arterial, venous and nerve supply grouped by tissue.
"""
import numpy as np


def terminal_routes(g, route, arterial, venous, neural, border):
    # Use the actual registered toe axes. A 5th toe is neither level with
    # the hallux nor a scaled copy of it. Units here only set drawing size.
    for i, ray in enumerate(g.pins):
        near, end = ray[1], ray[-1]
        a, b = near.mean(0), end.mean(0)
        low, high = end.min(0), end.max(0)
        half = (high-low)*.5
        toe = str(i+1)
        name = ['拇趾', '第2趾', '第3趾', '第4趾', '第5趾'][i]
        title = ['hallux', 'second toe', 'third toe', 'fourth toe', 'fifth toe'][i]
        arteries, nerves, veins = [], [], []
        for side in (1, -1):
            # Positive x is medial. Most sides arise at an interdigital
            # space. The two free borders have a different upstream trunk.
            j = i-1 if side == 1 else i
            if 0 <= j < 4:
                start_a, start_n = arterial[j], neural[j]
            else:
                start_a, start_n = border[0 if j < 0 else 1]
            start_v = venous[min(3, max(0,j))]
            width = np.ptp(near[:,0])*.44
            p = a + [side*width, 3, -7.6]
            d = b + [side*(half[0]+.26), -.4, -half[2]-1.1]
            pad = [b[0]+side*.19*half[0], high[1]+1.28, low[2]-.8]
            leading = [start_a]
            if j == -1:
                leading += [[44,66,0]]
            if j == 4:
                leading += [[-38,31,-8], [-47,43,.2], [-47,52,4.1]]
            arteries.append(([*leading, p, d, pad], [.62,.55,.48,.22]))

            # Continue towards the pad. Give the ascending periungual
            # branch its own curve at the side of the terminal phalanx.
            q = p + [side*.97, .2, -1.54]
            fork = d + [side*.92, -.1, -1.54]
            pulp = [b[0]+side*.52*half[0], high[1]+1.48, low[2]-2.1]
            nailside = [b[0]+side*(half[0]+1.3), b[1]+1, b[2]+.85]
            nail = [b[0]+side*.69*half[0], high[1]-.9, high[2]+1.1]
            nerves.append(([start_n, q, fork], [.64,.52,.40]))
            nerves.append(([fork, .48*fork+.52*np.array(pulp)+[0,0,-.55], pulp], [.41,.23]))
            nerves.append(([fork, nailside, nail], [.37,.2]))

            # Show one return per side, joining the corresponding web.
            # For a free margin, collect towards the opposite side of the
            # same toe rather than inventing a fifth intermetatarsal vein.
            qv = p + [-side*1.5, -1, -3.25]
            dv = d + [-side*1.6, .7, -2.85]
            tip = [b[0]+side*.28*half[0], high[1]-.2, low[2]-3.4]
            if j in (-1, 4):
                middle = (a+b)*.5 + [side*.66*width, 1, -12.8 if i == 0 else -9.6]
                qv[0] = a[0] - side*width*.23
                qv[2] -= 1.8
                veins.append(([tip, dv, middle, qv, start_v], [.21,.36,.44,.51]))
            else:
                veins.append(([tip, dv, qv, start_v], [.2,.38,.45,.51]))

        def add(prefix, zh, en, plates, note, paths, refs):
            route(prefix+'D'+toe, name+zh, en+' — '+title, 'foot', 'plantar', plates, note, paths)
            g.item[-1].update(digit=i+1, references=refs)

        add('AR', '趾底固有动脉', 'Proper plantar digital arteries', [520,521,522,523],
            ['内侧示足底内侧动脉供血的一型，外侧来自第1间隙。', '两侧来自相邻趾间隙。',
             '两侧来自相邻趾间隙。', '两侧来自相邻趾间隙。', '外侧示足底外侧动脉的边缘支，内侧来自第4间隙。'][i]
            +'沿两侧趋向趾腹。未推定吻合口或优势供血侧。', arteries,
            ['https://www.ncbi.nlm.nih.gov/books/NBK560912/', 'https://doi.org/10.1177/107110078500500507'][:2 if i == 0 else 1])
        add('NR', '趾底固有神经', 'Proper plantar digital nerves', [520,521,522,528],
            ('两侧示足底内侧神经分布。' if i < 3 else '内侧示足底内侧神经、外侧示足底外侧神经分布。'
             if i == 3 else '两侧示足底外侧神经分布。')+'示皮支、趋向趾腹及绕向甲周的代表支，不表示感觉边界或末梢数目。', nerves,
            ['https://www.imaios.com/en/e-anatomy/anatomical-structures/common-plantar-digital-branches-of-medial-plantar-nerve-1557861372'])
        add('VE', '趾底静脉', 'Plantar digital veins', [520,521,522],
            '由趾腹两侧向趾蹼汇流，接足底跖静脉。仅示回流方向，未推断个体静脉丛或交通。', veins,
            ['https://www.ncbi.nlm.nih.gov/books/NBK542295/',
             'https://www.elsevier.com/resources/anatomy/cardiovascular-system/veins/plantar-digital-veins-right/18730'])
