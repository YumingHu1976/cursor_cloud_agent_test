export const RESEARCH_PRESET_KEYS = ['ai_strategy_research_hourly']

export function getResearchPreset(presetKey) {
  const key = String(presetKey || '').trim()
  if (key !== 'ai_strategy_research_hourly') return null

  const prompt = `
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
`.trim()

  return {
    key,
    name: 'AI 产品与战略研究（按小时）',
    prompt,
  }
}

