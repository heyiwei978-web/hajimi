# 骨科病种包手术指征核对与修订（首批，待医学审核）

基线：`ae34a3ae69bf03f249855b4d28bbcf45221bd5a1`。范围：/writer，不改旧病历库、身份账本、术式、用药、发布配置和 DeepSeek 接口。下文讨论模板，不代替实际诊疗决策。

## 必须改：本病例的手术理由不能由病名和默认数值代填

| 病种包 | 原有风险 | 草案改法 | 已用于核对的依据 |
| --- | --- | --- | --- |
| 胫骨平台骨折（含腓总神经损伤关联包） | 塌陷默认值及可空的平台增宽选项可以直接导出确定手术指征；“有塌陷”不等于必须手术 | 手术指征格记录本例的关节面移位、增宽、力线异常或不稳中真正支持手术的所见；查房中不再把塌陷单独视作指征。闭合性腓总神经损伤本身，不在该格代替骨折内固定理由 | [AO 外侧平台劈裂塌陷](https://surgeryreference.aofoundation.org/orthopedic-trauma/adult-trauma/proximal-tibia/lateral-plateau-split-depression-fracture)；[Assink 等，2024 原始比较研究](https://pubmed.ncbi.nlm.nih.gov/38813973/)（研究人群为 CT 移位不超过 4 mm 的微移位骨折，不转为通用手术阈值） |
| Pilon 骨折（牵引后内固定、外固定后分期内固定） | 把软组织“已允许手术”写作指征，且两期容易共用理由 | 牵引后或二期内固定记录支持关节面重建的实际影像；一期外固定记录临时稳定需求及不宜立即切开的软组织依据；二期不复用一期理由。软组织恢复及针道情况另在术前评估中据实核对，不能由术后天数推定 | [AO 胫骨远端复杂关节内骨折分期处理](https://surgeryreference.aofoundation.org/orthopedic-trauma/adult-trauma/distal-tibia/complete-multifragmentary-articular-and-metaphyseal-fracture/orif-plate-and-screws-through-anteromedial-approach) |
| 老年移位型股骨颈骨折（全髋、半髋） | “非手术治疗需长期卧床”过于绝对；“半髋时间短、出血少”或“全髋远期更好”不是对单例的完整依据 | 记载实际移位证据与选全髋或半髋的个体化理由；综合伤前户外行走、生活独立性、合并症、风险和预期功能。模板不把年龄或 Garden 分型单独等同于特定置换方案。AAOS 的老年适用范围不外推到年轻成人保头病例 | [AAOS 老年髋部骨折指南](https://www.aaos.org/quality/quality-programs/hip-fractures-in-older-adults/)；[NICE CG124 §1.6](https://www.nice.org.uk/guidance/cg124/chapter/Recommendations#surgical-procedures) |
| 髌骨骨折 | 默认分离、台阶和“伸膝装置中断”会被当成本例事实 | 手术指征格按实际影像移位、关节面台阶或已查实的伸膝装置损伤填写。疼痛致不能配合、制动中未评估等，不能直接写成伸膝装置断裂；区分骨折固定指征与所选固定方式 | [AO 髌骨查体与伸膝装置](https://surgeryreference.aofoundation.org/orthopedic-trauma/adult-trauma/patella/further-reading/patient-examination) |

## 建议改：合并前与后续批次

- 这批只改上述 7 个包，其中 Pilon 分期有两份术前小结，共 8 个手术指征格。使用内置“按本例填”输入，不要求把院内的数值、人员、手术时间格搬出来。指征理由是基于本例的简短叙述；未确认不能填假值。整格已有手写或旧预设时，现有引擎仍优先保留它们，不能把这次改动当成全站安全拦截；使用时核对旧预设，实际结果不要保存为通用文字。
- 胫骨平台的分型、骨折形态及手术入路前后联动；股骨颈 Garden III/IV 的“完全移位”及髋柄选择跨文书不一致；髌骨固定方式与手术记录文字一致性，仍需独立修订。默认“无手术禁忌”和院内固定讨论尾句不在本次指征改动内；须按实际评估确认，不能将模板当成结论。
- 其余病种：先逐个核对治疗路径选择和替代方案，优先处理急诊复位与最终固定易混淆的包、关节不稳与影像阈值以及择期关节置换。骨关节炎置换的转诊依据不应仅是影像级别；[NICE NG226 §1.6](https://www.nice.org.uk/guidance/ng226/chapter/Recommendations#referral-for-joint-replacement) 是转诊评估依据，不能代替最终手术决定。

## 教材定位与尚未确认

用户上传的是《洛克伍德与格林成人骨折》中文版第 8 版。下卷章首定位（书页／本卷 PDF 页）：股骨颈第 49 章 1840／245，髌骨及伸膝装置第 54 章 2055／460，胫骨平台第 55 章 2086／491，Pilon 第 58 章 2241／646。这些是目录索引，本轮未成功重新打开原文核对具体指征段落，不能把章首当成上述结论的原文引页；不推断“书中没写”，也不把病种包引用的英文第 10 版章号当作中文第 8 版章号。首批修订所依据的是上表已核的指南、资料和原始研究。
