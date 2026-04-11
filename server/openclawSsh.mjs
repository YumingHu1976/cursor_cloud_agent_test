import { spawn } from 'node:child_process'
import fs from 'node:fs'

function nowIso() {
  return new Date().toISOString()
}

function hasValue(s) {
  return String(s || '').trim().length > 0
}

function readTextSafe(p) {
  try {
    return fs.readFileSync(p, 'utf8')
  } catch {
    return ''
  }
}

export function loadOpenClawSshConfig(env) {
  const host = String(env.OPENCLAW_SSH_HOST || '').trim()
  const portRaw = String(env.OPENCLAW_SSH_PORT || '').trim()
  const user = String(env.OPENCLAW_SSH_USER || '').trim()
  const keyPath = String(env.OPENCLAW_SSH_KEY_PATH || '').trim()
  const cliBin = String(env.OPENCLAW_CLI_BIN || 'openclaw').trim()
  const defaultTz = String(env.OPENCLAW_CRON_DEFAULT_TZ || 'Asia/Shanghai').trim()

  const port = portRaw ? Number(portRaw) : 22
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 22,
    user,
    keyPath,
    cliBin,
    defaultTz,
  }
}

export async function sshExec(deps) {
  const { cfg, remoteCommand, stdinText, timeoutMs } = deps

  if (!hasValue(cfg?.host)) {
    return { ok: false, error: { code: 'missing_openclaw_ssh_host', message: '未配置 OPENCLAW_SSH_HOST。' } }
  }
  if (!hasValue(cfg?.user)) {
    return { ok: false, error: { code: 'missing_openclaw_ssh_user', message: '未配置 OPENCLAW_SSH_USER。' } }
  }
  if (!hasValue(remoteCommand)) {
    return { ok: false, error: { code: 'invalid_remote_command', message: 'remoteCommand 不能为空。' } }
  }
  if (cfg?.keyPath && !fs.existsSync(cfg.keyPath)) {
    return {
      ok: false,
      error: {
        code: 'missing_openclaw_ssh_key',
        message: `OPENCLAW_SSH_KEY_PATH 不存在：${cfg.keyPath}`,
      },
    }
  }

  const sshArgs = []
  sshArgs.push('-o', 'BatchMode=yes')
  sshArgs.push('-o', 'StrictHostKeyChecking=accept-new')
  sshArgs.push('-o', 'ConnectTimeout=10')
  if (cfg?.keyPath) sshArgs.push('-i', cfg.keyPath)
  if (cfg?.port) sshArgs.push('-p', String(cfg.port))
  sshArgs.push(`${cfg.user}@${cfg.host}`)
  sshArgs.push('--', remoteCommand)

  const startedAt = nowIso()
  const child = spawn('ssh', sshArgs, { stdio: ['pipe', 'pipe', 'pipe'] })

  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (d) => (stdout += d))
  child.stderr.on('data', (d) => (stderr += d))

  if (hasValue(stdinText)) {
    child.stdin.write(String(stdinText))
  }
  child.stdin.end()

  const timeout = setTimeout(() => {
    try {
      child.kill('SIGKILL')
    } catch {
      // ignore
    }
  }, Math.max(1000, Number(timeoutMs || 30_000)))

  const code = await new Promise((resolve) => {
    child.on('close', (c) => resolve(typeof c === 'number' ? c : 1))
    child.on('error', () => resolve(1))
  })
  clearTimeout(timeout)

  return {
    ok: code === 0,
    code,
    stdout,
    stderr,
    startedAt,
    keyFingerprintHint: cfg?.keyPath ? readTextSafe(cfg.keyPath).slice(0, 0) : '', // placeholder: avoid leaking keys
  }
}

export function buildRemoteShScript(scriptText) {
  // 通过 stdin 传输脚本内容，避免引号问题；远端用 sh 执行。
  return `sh -lc 'cat | sh'`
}

export function b64EncodeUtf8(text) {
  return Buffer.from(String(text || ''), 'utf8').toString('base64')
}

export function buildRemoteTempFileScript(deps) {
  const { b64, onFilePathEnv, runBody } = deps
  // b64 不包含单引号，安全放入单引号字符串中
  const envName = String(onFilePathEnv || 'SF_TMP')
  return [
    'set -e',
    `TMP="$(mktemp)"`,
    `echo '${String(b64 || '')}' | base64 -d > \"$TMP\"`,
    `${envName}=\"$TMP\"`,
    'export ' + envName,
    String(runBody || ''),
    'rm -f "$TMP" || true',
  ].join('\n')
}

