// 子进程执行封装：只依赖 node 标准库；返回结构化结果，供基线脚本聚合计时与输出摘要。
import { spawn } from 'node:child_process'

const DEFAULT_OUTPUT_LIMIT = 200_000

export function runCommand(command, args = [], options = {}) {
  const {
    cwd = process.cwd(),
    timeoutMs = 0,
    env = process.env,
    shell = process.platform === 'win32',
    outputLimit = DEFAULT_OUTPUT_LIMIT,
  } = options
  return new Promise((resolve) => {
    const startedAt = Date.now()
    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    let timer = null
    let child
    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve({
        command,
        args,
        cwd,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
        timedOut,
        ...result,
      })
    }
    try {
      child = spawn(command, args, { cwd, env, shell, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (err) {
      finish({ exitCode: null, error: err instanceof Error ? err.message : String(err) })
      return
    }
    const append = (buf, chunk) => {
      if (buf.length >= outputLimit) return buf
      return (buf + chunk.toString('utf8')).slice(0, outputLimit)
    }
    child.stdout.on('data', (chunk) => {
      stdout = append(stdout, chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr = append(stderr, chunk)
    })
    child.on('error', (err) => finish({ exitCode: null, error: err.message }))
    child.on('close', (code, signal) => finish({ exitCode: code, signal }))
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true
        try {
          child.kill()
        } catch {
          // 进程可能已经退出
        }
      }, timeoutMs)
    }
  })
}

// 从命令输出中挑选若干摘要行，避免报告被大段构建日志淹没。
export function summarizeOutput(result, maxLines = 8) {
  const lines = `${result.stdout}\n${result.stderr}`
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length <= maxLines) return lines
  return [...lines.slice(0, 3), `…（省略 ${lines.length - maxLines} 行）`, ...lines.slice(-(maxLines - 3))]
}
