/**
 * 内置内容维度 Schema（代码真源）；用户自建写入 server/data/contentDimensionSchemas.json。
 */

/** @type {Record<string, unknown>} */
const BASELINE = {
  id: 'builtin_content_dimension_baseline_v1',
  key: 'content_dimension_baseline_v1',
  name: '内容维度基线（漫剧/网文泛内容版）',
  description:
    '用于内容向原矿熔炼时统一「分析坐标系」：规定本轮优先扫描哪些角度、必看哪些维度，以及每个维度下要回答的核心问题；不替代熔炼 Prompt，也不产出最终结论。',
  domain: 'content_analysis',
  status: 'published',
  version: 1,
  items: [
    {
      key: 'core_premise',
      label: '核心设定 / 题材壳',
      description: '故事挂在什么题材与世界观壳子上；观众第一眼如何理解「这是个什么故事」。',
      guidingQuestions: [
        '题材标签是什么？（重生、复仇、甜宠、悬疑等）',
        '世界观是强设定还是轻设定？设定是否直接驱动冲突？',
        '「壳」与人物目标是否一致，还是壳大、人物小？',
      ],
      isRequired: true,
      sortOrder: 0,
    },
    {
      key: 'entry_hook',
      label: '入口热因',
      description: '用户第一次被什么吸引点进来；入口吸引力来自单点还是组合拳。',
      guidingQuestions: [
        '第一次被吸引的是设定、反差、人设、关系，还是即时爽点？',
        '入口信息是否在前 30 秒内交代清楚「要看什么」？',
        '入口吸引力来自单点还是组合拳？各点之间是否互相加强？',
      ],
      isRequired: true,
      sortOrder: 1,
    },
    {
      key: 'retention_hook',
      label: '留存热因',
      description: '观众继续追下去的理由；留存动力与入口热因是否同一件事。',
      guidingQuestions: [
        '继续追的原因是情绪兑现、关系推进、智力参与还是世界扩展？',
        '每集/每章是否给出「下一钩子」？',
        '留存动力和入口热因是否是同一件事？若不是，转化是否顺滑？',
      ],
      isRequired: true,
      sortOrder: 2,
    },
    {
      key: 'emotional_payoff',
      label: '情绪代偿类型',
      description: '观众在这里主要代偿哪种情绪；代偿是否可持续、是否会被透支。',
      guidingQuestions: [
        '主导情绪是爽、虐、甜、怕、燃、治愈中的哪一种或混合？',
        '代偿是即时爆发型还是延迟兑现型？',
        '若连续多段同类情绪，是否出现麻木或需要换味？',
      ],
      isRequired: false,
      sortOrder: 3,
    },
    {
      key: 'payoff_structure',
      label: '爽点递进结构',
      description: '爽点/情绪高点如何排布与升级；是否存在节奏模板。',
      guidingQuestions: [
        '爽点是小步快跑还是阶段性大爆？',
        '相邻两次高点之间用什么「垫」与「拖」？',
        '是否存在可复用的递进模板（如压制—反转—再压制）？',
      ],
      isRequired: false,
      sortOrder: 4,
    },
    {
      key: 'opening_structure',
      label: '开篇钩子结构',
      description: '开篇如何铺信息、何时给钩子；信息顺序是否服务入口热因。',
      guidingQuestions: [
        '开篇是先抛结果、先立人设还是先铺关系？',
        '第一个强钩子出现在什么位置？是否太晚或太散？',
        '开篇信息密度是否压过人物？',
      ],
      isRequired: false,
      sortOrder: 5,
    },
    {
      key: 'protagonist_response',
      label: '主角反应机制',
      description: '主角最有辨识度的反应方式；面对压制时如何带来情绪代偿。',
      guidingQuestions: [
        '主角最有辨识度的是身份标签还是处理问题的方式？',
        '面对压制时是隐忍、反击、讲道理、算计还是掀桌？',
        '这种反应方式如何带来情绪代偿？是否与观众预期对齐？',
      ],
      isRequired: false,
      sortOrder: 6,
    },
    {
      key: 'relationship_engine',
      label: '人物关系引擎',
      description: '关系张力从哪里来、如何被利用来推进剧情与情绪。',
      guidingQuestions: [
        '核心关系是对抗、依附、误会、同盟还是三角？',
        '关系变化是否每段都有「可见动作」？',
        '关系是否承担主要推进力，还是只是背景板？',
      ],
      isRequired: false,
      sortOrder: 7,
    },
    {
      key: 'conflict_escalation',
      label: '冲突升级方式',
      description: '冲突如何从个人层面抬到更大 stakes；升级是否可信、是否重复。',
      guidingQuestions: [
        '冲突升级靠信息揭露、资源变化、道德抉择还是外部势力？',
        '升级节奏是否过平或过陡？',
        '是否存在重复的升级套路？',
      ],
      isRequired: false,
      sortOrder: 8,
    },
    {
      key: 'refresh_lever',
      label: '老题材翻新杠杆',
      description: '在常见题材里用什么新杠杆制造新鲜感。',
      guidingQuestions: [
        '老梗之外，翻新的杠杆是设定、视角、人设反差还是叙事结构？',
        '翻新是否只停留在口号，还是有情节支撑？',
        '若没有明显翻新，内容是否仍靠执行细节取胜？',
      ],
      isRequired: false,
      sortOrder: 9,
    },
    {
      key: 'sliceability',
      label: '可切片传播单元',
      description: '哪些片段天然适合截断传播；单元是否自带标题感与情绪闭环。',
      guidingQuestions: [
        '是否存在「单段就能看懂」的高光或金句位？',
        '切片单元是否有完整的小情绪弧？',
        '切片是否会剧透核心悬念？',
      ],
      isRequired: false,
      sortOrder: 10,
    },
    {
      key: 'platform_fit',
      label: '平台内容适配',
      description: '内容形态与节奏是否贴合目标平台的观看习惯与时长。',
      guidingQuestions: [
        '节奏更像长剧、短剧还是连载网文？',
        '信息密度是否符合竖屏/碎片化观看？',
        '互动或评论区语境是否在文本中被预设（梗、槽点、二创点）？',
      ],
      isRequired: false,
      sortOrder: 11,
    },
  ],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  origin: 'builtin',
}

const BUILTIN_KEYS = new Set([BASELINE.key])

export function getBuiltinContentDimensionSchemas() {
  return [structuredClone(BASELINE)]
}

export function isBuiltinContentDimensionSchemaKey(key) {
  return BUILTIN_KEYS.has(String(key || '').trim())
}
