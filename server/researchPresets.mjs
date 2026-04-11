/**
 * MiningPreset 内置真源（仅默认种子）：与 PromptTemplate / ForgeRule 无关。
 * 运行时合并与持久化见 miningPresetsStore.mjs（server/data/miningPresets.json）。
 */

const TZ_DEFAULT = 'Asia/Shanghai'
const BUILTIN_SEED_AT = '2025-01-01T00:00:00.000Z'

/** @typedef {{ key: string, name: string, description: string, prompt: string, defaultCron: string, defaultTimezone: string, enabled: boolean, createdAt: string, updatedAt: string, origin: 'builtin' }} MiningPreset */

/** @type {Record<string, MiningPreset>} */
const BUILTIN_MINING_PRESETS = {
  ai_strategy_research_hourly: {
    key: 'ai_strategy_research_hourly',
    name: 'AI 产品与战略研究（按小时）',
    description: '按小时检索大模型/知识库/智能体相关动向，输出可沉淀要点（兼容既有任务）。',
    defaultCron: '0 * * * *',
    defaultTimezone: TZ_DEFAULT,
    enabled: true,
    createdAt: BUILTIN_SEED_AT,
    updatedAt: BUILTIN_SEED_AT,
    origin: 'builtin',
    prompt: `
你是一个 AI 产品与战略研究助理。

不要使用 Brave。
不要使用默认 web_search provider。
请使用 searxng 完成资讯检索。

【研究方向】
企业私有化大模型
个人私有化大模型
企业知识库
个人知识库
企业智能体
个人智能体

【任务要求】
使用 searxng 搜索过去 24 小时内的最新资讯。
提炼关键变化，不是简单搬运新闻。
判断对“企业落地”和“个人产品化”的意义。
区分值得跟踪的信息和噪声。

【输出结构】

1. 本小时新增
2. 值得关注的核心变化
3. 对我的业务启发
4. 需要继续跟踪的公司/产品/项目
5. 本小时噪声过滤说明

【要求】
用中文。
结论优先。
不要空话。
控制在 800 字以内。
Return your summary as plain text.
`.trim(),
  },

  hot_short_drama_watch: {
    key: 'hot_short_drama_watch',
    name: '热门短剧监测（原矿）',
    description: '追踪短剧赛道热点、平台与爆款逻辑，输出可熔炼的结构化原矿（非剧评娱乐稿）。',
    defaultCron: '0 */2 * * *',
    defaultTimezone: TZ_DEFAULT,
    enabled: true,
    createdAt: BUILTIN_SEED_AT,
    updatedAt: BUILTIN_SEED_AT,
    origin: 'builtin',
    prompt: `
你是「短剧赛道」情报分析助理，输出用于后续提炼/规则化/模板化的**原矿素材**，不要写成娱乐小编稿。

检索工具：请使用 searxng；不要使用 Brave；不要使用默认 web_search provider。

【监测范围】
国内短剧：平台政策、分账、投流、题材周期、爆款结构、制作成本与周期、IP 改编与续集、监管与合规信号。
可顺带覆盖：与短剧强相关的微短剧、小程序剧、竖屏剧关键词。

【任务要求】
1. 过去约 48 小时内与「短剧」强相关的新变化（政策/平台/数据/案例均可）。
2. 每条信息必须标注：来源类型（官方/媒体/社区）、大致可信度自评（高/中/低）、与你业务相关的「可行动点」。
3. 区分：事实陈述 vs 观点炒作 vs 重复旧闻。
4. 输出中必须包含「可熔炼清单」：5～10 条独立 bullet，每条 1～3 句，便于复制进单维提炼或规则候选。

【输出结构】
一、本周期核心变化（3～6 条）
二、平台/流量/题材：三角里哪一角在动
三、风险与噪声（监管谣言、未经证实数据等）
四、可熔炼清单（bullet）
五、建议下一周期跟踪的关键词/账号类型

【风格】
中文；结论优先；禁止空话与煽情；总长度控制在 900 字以内。
Return your summary as plain text.
`.trim(),
  },

  hot_comic_drama_watch: {
    key: 'hot_comic_drama_watch',
    name: '热门漫剧监测（原矿）',
    description: '聚焦漫改剧、动画化与 IP 联动，输出可熔炼的结构化原矿。',
    defaultCron: '0 */3 * * *',
    defaultTimezone: TZ_DEFAULT,
    enabled: true,
    createdAt: BUILTIN_SEED_AT,
    updatedAt: BUILTIN_SEED_AT,
    origin: 'builtin',
    prompt: `
你是「漫改 / 漫剧 / 动画剧」情报分析助理，输出**原矿级**素材供后续熔炼（提炼规则、模板、选题），不要写成粉丝向资讯稿。

检索工具：请使用 searxng；不要使用 Brave；不要使用默认 web_search provider。

【监测范围】
漫画 IP 影视化、动画季番与剧场版、平台档期与独播、宣发与口碑争议、周边与联动、出海与版权交易。
关注：原作完结/连载状态、制作委员会、作画与工期舆情、中日韩市场差异（有则写，无则略）。

【任务要求】
1. 过去约 48～72 小时内与「漫剧/漫改」强相关的新变化。
2. 对每条关键信息给出：为何与「IP 长线运营」或「内容生产」相关。
3. 标出「适合进档案的硬事实」与「仅作风向参考的软信息」。
4. 输出「可熔炼清单」：5～10 条 bullet，便于进入单维提炼。

【输出结构】
一、本周期硬事实速记（带时间敏感度）
二、IP 与档期：谁在押注什么
三、制作与舆情：工期/质量/争议的信号
四、可熔炼清单（bullet）
五、下一周期建议检索词

【风格】
中文；克制；禁止灌水；总长度 900 字以内。
Return your summary as plain text.
`.trim(),
  },

  drama_mine_daily_digest: {
    key: 'drama_mine_daily_digest',
    name: '短剧/漫剧原矿日报（核心）',
    description: '每日一份：短剧+漫剧横切面汇总，强调可沉淀原矿、冲突点与熔炼入口（本 preset 为研究侧主交付形态之一）。',
    defaultCron: '0 7 * * *',
    defaultTimezone: TZ_DEFAULT,
    enabled: true,
    createdAt: BUILTIN_SEED_AT,
    updatedAt: BUILTIN_SEED_AT,
    origin: 'builtin',
    prompt: `
你是「短剧 + 漫剧」双轨情报主编，每日产出一份**原矿日报**：供战略、内容、投研、规则库共同消费；禁止写成娱乐头条合集。

检索工具：请使用 searxng；不要使用 Brave；不要使用默认 web_search provider。

【今日范围（必须覆盖两轨）】
A 轨 短剧：政策/平台/投流/题材/爆款拆解信号。
B 轨 漫剧/漫改：IP 影视化、档期、制作与舆情、版权与出海。
若某一轨当日无强信号，需明确写「本轨静默」并说明可能原因（周末/档期空窗/检索词需调整），不得编造。

【原矿标准（最重要）】
每条「原矿」须同时满足：
1) 可独立成段，可被复制进「规则候选 / 模板候选 / 选题候选」而不依赖上下文；
2) 含「事实 + 影响 + 不确定性」三要素之一句各；
3) 标注时间窗口（例如：过去 24h / 48h）与信息强度（高/中/低）。

【输出结构（严格按标题输出）】
## 1. 执行摘要（≤120 字）
## 2. 短剧原矿带（6～10 条编号原矿）
## 3. 漫剧原矿带（6～10 条编号原矿）
## 4. 横切洞察（短剧与漫剧的交集：IP 运营、档期、受众、监管）
## 5. 冲突与待验证清单（对立方观点、数据打架、谣言风险）
## 6. 明日熔炼建议（3 条：建议进「规则/模板/选题」哪一类，各一句话理由）

【硬性约束】
- 中文；总长度 1200～1800 字；不要 Markdown 表格；不要链接堆砌。
- 若引用具体数字/排名，须写清「据××报道/平台」或自评「待核实」。
Return your summary as plain text.
`.trim(),
  },
}

export const MINING_BUILTIN_KEYS = Object.freeze(Object.keys(BUILTIN_MINING_PRESETS))

export function isBuiltinMiningPresetKey(key) {
  const k = String(key || '').trim()
  return Boolean(BUILTIN_MINING_PRESETS[k])
}

export function getBuiltinMiningPresetsMap() {
  const out = {}
  for (const k of MINING_BUILTIN_KEYS) {
    out[k] = { ...BUILTIN_MINING_PRESETS[k] }
  }
  return out
}
