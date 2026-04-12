import { getJobRawMdFileContent, listJobRawMdFiles } from './openclawAdminClient.mjs'

/** 返回给前端的合并正文预览长度（UTF-16 码元） */
export const SMELT_COMBINED_PREVIEW_CHARS = 1000
/** 响应 JSON 中附带全文 combinedContent 的上限 */
export const SMELT_COMBINED_BODY_RESPONSE_MAX = 65536

/**
 * 组装熔矿输入包（Phase 5/6 共享）：逐个经 Admin 拉取远端正文，严格模式遇错即返。
 *
 * @param {object} adminCfg OpenClaw Admin 配置
 * @param {string} jobId
 * @param {string[]} selectedFileIds 已校验、去重后的 id 列表
 */
export async function buildSmeltInputPackage(adminCfg, jobId, selectedFileIds) {
  let folderSource
  let folderIsFallback
  const listMeta = await listJobRawMdFiles(adminCfg, jobId)
  if (listMeta.ok && listMeta.data && typeof listMeta.data === 'object') {
    const d = listMeta.data
    if (typeof d.folderSource === 'string') folderSource = d.folderSource
    if (typeof d.folderIsFallback === 'boolean') folderIsFallback = d.folderIsFallback
  }

  const resolvedFiles = []
  const segments = []
  let totalContentLength = 0

  for (const fileId of selectedFileIds) {
    const r = await getJobRawMdFileContent(adminCfg, jobId, fileId)
    if (!r.ok) {
      const st =
        r.error?.details && typeof r.error.details === 'object' && 'status' in r.error.details
          ? Number(r.error.details.status)
          : NaN
      const httpStatus = Number.isFinite(st) && st >= 400 && st < 600 ? st : 502
      return {
        ok: false,
        status: httpStatus,
        code: 'research_smelt_raw_read_failed',
        message: r.error.message,
        details: {
          step: 'remote_raw_read',
          failedFileId: fileId,
          upstreamCode: r.error.code,
          upstream: r.error.details,
        },
      }
    }
    const d = r.data && typeof r.data === 'object' ? r.data : {}
    const content = String(d.content ?? '')
    const name = String(d.name || d.fileId || fileId).trim() || fileId
    const contentLength = content.length
    totalContentLength += contentLength
    resolvedFiles.push({ fileId, name, contentLength })
    segments.push(`<!-- smelt-file:${fileId} -->\n${content}`)
  }

  const combinedContent = segments.join('\n\n')
  const combinedPreview = combinedContent.slice(0, SMELT_COMBINED_PREVIEW_CHARS)
  const combinedContentOmittedForResponse = combinedContent.length > SMELT_COMBINED_BODY_RESPONSE_MAX

  const pkg = {
    jobId,
    resolvedFiles,
    totalContentLength,
    combinedContent,
    combinedPreview,
    combinedContentOmittedForResponse,
    ...(folderSource !== undefined ? { folderSource } : {}),
    ...(folderIsFallback !== undefined ? { folderIsFallback } : {}),
  }

  return { ok: true, pkg }
}
