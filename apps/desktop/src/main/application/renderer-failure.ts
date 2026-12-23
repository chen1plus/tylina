import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import type { BrowserWindow, MessageBoxOptions, RenderProcessGoneDetails } from 'electron'

export interface RendererFailureDiagnostic {
  schemaVersion: 1
  time: string
  appVersion: string
  electronVersion: string
  chromiumVersion: string
  platform: string
  arch: string
  reason: RenderProcessGoneDetails['reason']
  exitCode: number
  exitCodeHex: string
  duringClose: boolean
}

export function createRendererFailureHandler({
  filePath,
  appVersion,
  getLocale,
  showMessageBox,
  requestRestart,
  onError = () => undefined
}: {
  filePath: string
  appVersion: string
  getLocale: () => 'en' | 'zh-CN'
  showMessageBox: (window: BrowserWindow, options: MessageBoxOptions) => Promise<{ response: number }>
  requestRestart: () => void
  onError?: (error: unknown) => void
}) {
  const prompting = new WeakSet<BrowserWindow>()
  function reportError(error: unknown): void {
    try { onError(error) } catch { /* A failure reporter must not prevent recovery. */ }
  }

  return (window: BrowserWindow, details: RenderProcessGoneDetails, duringClose: boolean): void => {
    const diagnostic: RendererFailureDiagnostic = {
      schemaVersion: 1,
      time: new Date().toISOString(),
      appVersion,
      electronVersion: process.versions.electron ?? 'unknown',
      chromiumVersion: process.versions.chrome ?? 'unknown',
      platform: process.platform,
      arch: process.arch,
      reason: details.reason,
      exitCode: details.exitCode,
      exitCodeHex: `0x${(details.exitCode >>> 0).toString(16).padStart(8, '0')}`,
      duringClose
    }
    // The renderer cannot log its own native crash. Keep only the latest
    // process metadata locally; never copy a document, prompt, or credentials.
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      writeFileSync(filePath, JSON.stringify(diagnostic, null, 2) + '\n', 'utf8')
    } catch (error) {
      reportError(error)
    }
    if (duringClose || window.isDestroyed() || prompting.has(window)) return

    prompting.add(window)
    const chinese = getLocale() === 'zh-CN'
    const detail = chinese
      ? `页面已异常退出（${diagnostic.reason}，${diagnostic.exitCodeHex}）。重启后可尝试恢复已保存的内容；最近尚未保存的修改可能丢失。`
      : `The editor process exited (${diagnostic.reason}, ${diagnostic.exitCodeHex}). Restart to try recovering saved content. Recent unsaved changes may be lost.`
    // This is a native main-process dialog: it works even with no renderer.
    // Do not restart automatically or silently loop on startup crashes.
    void Promise.resolve().then(async () => {
      if (window.isDestroyed()) return
      const result = await showMessageBox(window, {
        type: 'error',
        title: 'Tylina',
        message: chinese ? '编辑器页面停止运行' : 'The editor stopped running',
        detail,
        buttons: chinese ? ['重启 Tylina', '暂不重启'] : ['Restart Tylina', 'Not now'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })
      if (result.response === 0 && !window.isDestroyed()) requestRestart()
    }).catch(reportError).finally(() => prompting.delete(window))
  }
}
