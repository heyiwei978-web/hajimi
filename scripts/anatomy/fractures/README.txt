骨折教学动画的三角面接触复核

在项目根目录运行。沿用项目的 Node 22、three 和 scripts/anatomy/requirements.txt
列出的离线校验环境。精检需要 libigl 的 CGAL 绑定。不要在网页中加载检查器。
下文用 python 指代该环境的可执行文件。可改为完整路径，输出位置自行指定。
所有报告只允许新建。重复运行时请换文件名，较大的明细和临时数据放在仓库外。

一、快速复跑

先验证解释器、三角面、采样、变形与实际资源。最后一个命令的两个参数
分别是项目根目录和 Python 解释器。

  python -I -B -X utf8 scripts/anatomy/fractures/test_geometry.py
  node scripts/anatomy/fractures/test-sampler.mjs . python
  node scripts/anatomy/fractures/sample.mjs --synthetic --python python --hz 4

用真实分镜运行时，在终端设置以下 PowerShell 变量。替换输出目录为已存在的目录。

  $tool = 'scripts/anatomy/fractures'
  $out = '../checks'
  $id = 'fx-femoral-neck-cannulated-screw'
  $python = 'python'

盘点一例实际使用的网格和角色，不做几何判定。

  node "$tool/sample.mjs" --id $id --inventory --output "$out/inventory.json"

按动作规则跑完整一例，含镜头交界两侧、每镜中点、各规则边界和补充时刻。

  node "$tool/sample.mjs" --id $id --python $python --hz 24 --rules "$tool/case-data/$id-known.json" --rules "$tool/case-data/$id-review.json" --output "$out/full.json" --summary "$out/short.json" --all-faces

按镜次和对象对导出 CSV。首次、末次检出不表示中间连续接触。

  & $python -I -B -X utf8 "$tool/summary.py" "$out/full.json" --csv "$out/contacts.csv"

新病例可以先去掉 --rules，查询全部未归类接触。先用 --hz 2 --shots 3-6,8
定位问题，再跑全片。--times 1.23,4.56 可加指定秒数。分镜默认位于
content/anatomy/fractures/<id>.json，兼容 procedures。--board PATH 指定
临时分镜，--repo PATH 指定另一个项目根目录。未改三维场景时无需浏览器或显卡。
--sources 单独检查 GLB、校正包和坐标。--emit 将原型和每帧姿态写到标准输出，
通常直接在内存中送入 dynamic.py 即可，避免保存大型姿态流。

二、检查方法

采样器按项目 GLTFLoader 读取 UM context、leg、support、routes、skin
和 BP3D body-bone，核对资源散列，执行 contactPositions，再将坐标乘 1000。
调用 fractureRig(board, sources) 和 rig.pose(shot, fraction, false)，
更新世界矩阵。第一次遍历确定有角色的可见部件和拓扑，第二次按相同时间重放，
逐帧比对世界矩阵、索引、顶点和绘制范围的散列。摄像机位置不参与筛选。
同一 userData.partOf 下的部件合为一个实体，部件原始面号和偏移量保存在
assemblies。不同器械、不同骨块及独立移动的组织请分配不同实体名。
userData.axisIndex 从 0 起。只有正式规则决定允许范围，contact 提示仅供查阅。

dynamic.py 可单独读取 fx-mesh-v1 UTF-8 NDJSON。第一行含 meshes、objects、
rules，后续每行含递增的秒数 t、从 1 开始的 shot 和当时可见的所有 poses。
顶点为 Float32，三角形索引从 0 起。姿态矩阵使用 Three.js matrixWorld.elements
顺序。变化顶点可在姿态的 positions 中逐帧传递，reuse 只复用上次变形。
筛选先用物体和面包围盒，大网格继续按面分块，保留相切与共面候选。
CGAL 只检查不同实体的三角面接触。静止的相同网格对复用精检结果，每个采样
时刻仍会重新判定规则。零面积面保留编号并另计，整件退化时停止。

接触规则支持多次 --rules，顺序合并，不覆盖。规则文件为数组，或带 rules、
times 和 source 的对象。每条规则指定精确实体 a、b，秒数闭区间 start、end
和 reason。同一对象对的时间窗不得重叠。kind 可取以下三种值。

  baseline    独立来源已存在的接触。必须列出按 a、b 排列的 trianglePairs。
  expected    该动作预期出现的教学接触。可按部件和面区进一步限定。
  forbidden   该时间窗不应有任何面接触。

required 指定必须检出，maxPairs 限定每次面数。regionsA、regionsB 将部件全名
映射到 all 或多段 [起始面号, 面数]。面号按该部件原始索引顺序从 0 起。
不在名单内为 unclassified，超时窗、超面区、超数量、新增基线面或命中禁碰
为 abnormal。同一对实体同一帧可同时出现允许和异常两类接触，分别记录。

三、如何读结果

退出码 0 表示在给定采样范围和规则下未检出未分类接触、越界接触或显式缺样，
1 表示检出问题，2 表示输入或运行错误。仅对完整分镜检查总时长、相邻采样
间隔和镜号覆盖。筛选部分镜次会在 skippedRules 说明缺失或仅部分覆盖的窗口。
不要把局部结果当作全片结论。复核时请同时看下面各项。

  complete、requestedHz、shotSamples、maxStepSeconds 和 coverageFailures。
  missingCoreCategories、skipped、warnings、notes 和 policyFiles[].changed。
  byRule 保留未检出的规则，区分可选与必需。长期基线另列
  sameReferenceAtEverySample，便于发现基线接触消失或减少。
  byShotAndPair 列出每镜每组的次数、峰值面数、时刻、面号示例和解释。
  完整报告 events 逐时刻列明实体、三角面对数及散列。开启 --all-faces
  后，可按 facePairsSha256 从 faceSets 取回全部面号。计数单位为对象对
  在给定姿态中的接触事件，不代表人数、病例数或独立的穿透位置数。

始终逐条核实有理由的接触。离散采样不覆盖所有帧间运动，也不能排除完全内含、
同一实体内相交、单网格自交、未建模组织、隐藏对象或材质着色产生的偏差。
几何校验不能判断术式、植入深度和临床安全性，医学状态须独立保留。

四、复核基线与第一例规则

可选历史复查使用本地 Git 对象 7477880a56c0248da9be7526601611e561cae655。
需要该历史提交和完整资源。baseline.py 逐对比对原已有接触表，attachments.py
复核 73 处附着间隙。二者均不会运行建模管线，也不会改写原始资料。

  & $python -I -B -X utf8 "$tool/baseline.py" --output "$out/baseline.json"
  & $python -I -B -X utf8 "$tool/attachments.py" --output "$out/attachments.json"

仅第一例使用 case-data 中的 neck_rules.py。从原始 UM42 与 UM1、UM33 的
三角面接触出发，逐个按三个顶点的精确坐标核对切割后的面号。known 文件仅含
继承的面号与明确禁碰，review 文件列出各通道、器械工作端、切口和缝针的
教学接触假设，尚待医学审核。几何和时间调整后可在仓库外重算，逐条对照，
切勿把一次实际检测到的全部面交叉反写成允许名单。

  & $python -I -B -X utf8 "$tool/case-data/neck_rules.py" --prefix "$out/$id"

生成的 -map.json 给出原始与组装后面号对应，-known.json 和 -review.json
可分别传入 --rules。-combined.json 合并两份规则，使用它时不要重复传入前两份。
若分镜运动摘要或校正包散列变化，旧规则会被拒绝。若代码散列变化，检查输出
会提示复核。后续不同病例需分别核对自己的原始面、动作和预期区域。

五、新增另一例的规则

1. 先用 --inventory 取得实际实体名、部件名、角色、轴序号及被跳过的表面。
   对照分镜检查每个关键动作的参与者。用 --shots 和 --all-faces 做无规则探测，
   记录接触时间、部件、局部面号和变形版本，并保留修复前的失败证据。
2. 在 case-data 单独维护一例的生成器，跨病例只复用采样和几何算法。生成器
   应读取 id、动作次序、各镜秒数、坐标和器械规格。按累积镜长计算绝对时间，
   在 times 中补齐短促操作、反转点和接触边界。可调用 sources.mjs 的 poseHash
   和 loadSources，填入 source.poseSha256 和 source.overlaySha256 锁定输入。
3. 通过原始网格重算已有的接触，按实际面号映射。无独立证据就不要写 baseline。
   另列禁止交叉的具体实体对，写入 <id>-known.json。该例无已有接触和禁碰
   规则时，可使用空数组。分组后真实面号等于局部面号加该部件在 members 内的
   start，换拓扑后需要重建面号对应。
4. 根据器械结构选取工作端，根据独立运动轨迹、骨面或切口分区选取受作用区域。
   为每件器械、每条通道、每个切口分列有效时间和理由，写入 <id>-review.json。
   下例为假设夹持动作，仅说明格式。实际名称、面区、时窗与预期动作都须替换。

   {
     "times": [1.25, 1.375, 1.5],
     "rules": [{
       "a": "clamp-1", "b": "fragment-a", "kind": "expected", "required": true,
       "start": 1.25, "end": 1.5, "reason": "仅夹钳工作端与指定断块表面的夹持示意，待审核。",
       "regionsA": {"clamp-1/jaw": [[0, 12]]},
       "regionsB": {"fragment-a/cortex": [[20, 4], [105, 3]]}
     }]
   }

5. 同时加载两份规则复跑，逐一解释异常和未分类事件。时间窗以外或落到错误
   部件上的接触须回到几何和动作中排查。核实必要动作确有接触，再以完整分镜、
   至少 24 Hz 和补充关键帧复验。单独记录尚未建模或未覆盖的范围。
