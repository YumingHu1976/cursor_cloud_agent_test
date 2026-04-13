/** 定时研究「保存目录」标识：仅相对业务 slug，由 Admin 解析为 workspace 下的绝对路径。 */

export const RESEARCH_SAVE_DIR_MAX_LEN = 80

/**
 * 从任务名称生成默认 saveDir（仅 ASCII 小写 + 下划线；纯中文等无法生成时返回空串）。
 * @param {string} name
 */
export function slugifyResearchSaveDirFromName(name) {
  const s = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  return s.slice(0, RESEARCH_SAVE_DIR_MAX_LEN)
}

/**
 * @param {string} raw
 * @returns {{ ok: true, saveDir: string } | { ok: false, code: string, message: string }}
 */
export function normalizeResearchSaveDir(raw) {
  const t0 = String(raw ?? '').trim()
  const t = t0.toLowerCase()
  if (!t) {
    return { ok: false, code: 'invalid_save_dir', message: '保存目录（saveDir）不能为空。' }
  }
  if (t.length > RESEARCH_SAVE_DIR_MAX_LEN) {
    return {
      ok: false,
      code: 'invalid_save_dir',
      message: `saveDir 最长 ${RESEARCH_SAVE_DIR_MAX_LEN} 字符。`,
    }
  }
  if (t.includes('..') || t.includes('/') || t.includes('\\')) {
    return {
      ok: false,
      code: 'invalid_save_dir',
      message: 'saveDir 不能包含路径分隔符或 ".."（请使用目录分组标识，而非服务器路径）。',
    }
  }
  if (/^[\\/]/.test(t0) || /^[a-zA-Z]:[\\/]/.test(t0)) {
    return { ok: false, code: 'invalid_save_dir', message: 'saveDir 不能为绝对路径。' }
  }
  if (t.startsWith('.') || t.endsWith('.')) {
    return {
      ok: false,
      code: 'invalid_save_dir',
      message: 'saveDir 不能以句点开头或结尾。',
    }
  }
  if (/[:<>"|?*\u0000-\u001f]/.test(t)) {
    return { ok: false, code: 'invalid_save_dir', message: 'saveDir 含有非法字符。' }
  }
  // 单段业务标识：字母或数字开头与结尾，中间仅允许 _-
  if (!/^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/.test(t)) {
    return {
      ok: false,
      code: 'invalid_save_dir',
      message:
        'saveDir 仅允许小写字母、数字、下划线与连字符；须以字母或数字开头与结尾（目录分组标识，非中文项目名本身）。',
    }
  }
  return { ok: true, saveDir: t }
}
