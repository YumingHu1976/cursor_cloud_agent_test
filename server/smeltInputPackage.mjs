import { Buffer } from 'node:buffer'
import { getJobRawMdFileContent, listJobRawMdFiles } from './openclawAdminClient.mjs'

/** 返回给前端的合并正文预览长度（UTF-16 码元） */
export const SMELT_COMBINED_PREVIEW_CHARS = 1000
/** 响应 JSON 中附带全文 combinedContent 的上限 */
export const SMELT_COMBINED_BODY_RESPONSE_MAX = 65536

/**
 * 组装熔矿输入包（Phase 5/6 共享）：远端 Admin md + 可选本地语料文件。
 *
 * @param {object} adminCfg OpenClaw Admin 配置
 * @param {string} jobId
 * @param {string[]} selectedFileIds 远端原矿 id（可为空，若仅有语料）
 * @param {null | {
 *   sourceKey: string,
 *   files: { relPath: string, name: string, content: string }[],
 *   sourceName?: string,
 *   relativePathsPreview?: string[],
 * }} corpusPart
 */
export async function buildSmeltInputPackage(adminCfg, jobId, selectedFileIds, corpusPart = null) {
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

  if (corpusPart && Array.isArray(corpusPart.files) && corpusPart.files.length > 0) {
    const sk = String(corpusPart.sourceKey || '').trim()
    for (const f of corpusPart.files) {
      const rel = String(f.relPath || '').trim()
      const name = String(f.name || rel).trim() || rel
      const content = String(f.content ?? '')
      const contentLength = content.length
      totalContentLength += contentLength
      const token = Buffer.from(rel, 'utf8').toString('base64url')
      const fileId = `corpus:${sk}:${token}`
      resolvedFiles.push({ fileId, name, contentLength })
      segments.push(
        `<!-- smelt-file:${fileId} -->\n【语料来源: ${sk}】path: ${rel}\nfile: ${name}\n\n${content}`,
      )
    }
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
    ...(corpusPart && corpusPart.files?.length
      ? {
          corpusSourceSummary: {
            corpusSourceKey: String(corpusPart.sourceKey || '').trim(),
            ...(corpusPart.sourceName ? { corpusSourceName: String(corpusPart.sourceName).trim() } : {}),
            selectedCorpusFileCount: corpusPart.files.length,
            selectedCorpusRelativePathsPreview: (() => {
              const from = Array.isArray(corpusPart.relativePathsPreview) ? corpusPart.relativePathsPreview : []
              const cleaned = from.map((x) => String(x || '').trim().replace(/\\/g, '/')).filter(Boolean)
              if (cleaned.length) return cleaned.slice(0, 5)
              return corpusPart.files
                .map((f) => String(f.relPath || '').trim().replace(/\\/g, '/'))
                .filter(Boolean)
                .slice(0, 5)
            })(),
          },
        }
      : {}),
  }

  return { ok: true, pkg }
}
