import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow, RenderProcessGoneDetails } from 'electron'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createRendererFailureHandler } from '../../../src/main/application/renderer-failure'

const temporaryDirs: string[] = []
const details: RenderProcessGoneDetails = { reason: 'crashed', exitCode: -1073741819 }
function setup(chinese = false) {
  const directory = mkdtempSync(join(tmpdir(), 'tylina-renderer-failure-'))
  temporaryDirs.push(directory)
  const filePath = join(directory, 'v1', 'renderer-failure.json')
  const window = { isDestroyed: vi.fn(() => false) } as unknown as BrowserWindow
  const showMessageBox = vi.fn(async () => ({ response: 1 }))
  const requestRestart = vi.fn()
  const onError = vi.fn()
  const handle = createRendererFailureHandler({
    filePath, appVersion: '0.15.3', getLocale: () => chinese ? 'zh-CN' : 'en',
    showMessageBox, requestRestart, onError
  })
  return { directory, filePath, window, showMessageBox, requestRestart, onError, handle }
}

afterEach(() => {
  for (const directory of temporaryDirs.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('renderer failure recovery', () => {
  test('records bounded process metadata and prompts without automatically restarting', async () => {
    const x = setup()
    x.handle(x.window, details, false)
    const report = JSON.parse(readFileSync(x.filePath, 'utf8'))
    expect(report).toMatchObject({
      schemaVersion: 1, appVersion: '0.15.3', reason: 'crashed',
      exitCode: -1073741819, exitCodeHex: '0xc0000005', duringClose: false
    })
    expect(Object.keys(report).sort()).toEqual([
      'appVersion', 'arch', 'chromiumVersion', 'duringClose', 'electronVersion',
      'exitCode', 'exitCodeHex', 'platform', 'reason', 'schemaVersion', 'time'
    ])
    await vi.waitFor(() => expect(x.showMessageBox).toHaveBeenCalledOnce())
    expect(x.showMessageBox).toHaveBeenCalledWith(x.window, expect.objectContaining({
      defaultId: 1, cancelId: 1, buttons: ['Restart Tylina', 'Not now'],
      detail: expect.stringContaining('Recent unsaved changes may be lost')
    }))
    expect(x.requestRestart).not.toHaveBeenCalled()
  })

  test('restarts only after explicit selection and localizes the dialog', async () => {
    const x = setup(true)
    x.showMessageBox.mockResolvedValue({ response: 0 })
    x.handle(x.window, details, false)
    await vi.waitFor(() => expect(x.requestRestart).toHaveBeenCalledOnce())
    expect(x.showMessageBox).toHaveBeenCalledWith(x.window, expect.objectContaining({
      buttons: ['重启 Tylina', '暂不重启'], defaultId: 1, cancelId: 1
    }))
  })

  test('records failure during close without interrupting shutdown', async () => {
    const x = setup()
    x.handle(x.window, details, true)
    expect(JSON.parse(readFileSync(x.filePath, 'utf8')).duringClose).toBe(true)
    await Promise.resolve()
    expect(x.showMessageBox).not.toHaveBeenCalled()
    expect(x.requestRestart).not.toHaveBeenCalled()
  })

  test('suppresses overlapping recovery dialogs and ignores restart after destruction', async () => {
    const x = setup()
    let resolve!: (value: { response: number }) => void
    x.showMessageBox.mockImplementation(() => new Promise(done => { resolve = done }))
    x.handle(x.window, details, false)
    x.handle(x.window, { reason: 'oom', exitCode: 1 }, false)
    await vi.waitFor(() => expect(x.showMessageBox).toHaveBeenCalledOnce())
    expect(JSON.parse(readFileSync(x.filePath, 'utf8')).reason).toBe('oom')
    vi.mocked(x.window.isDestroyed).mockReturnValue(true)
    resolve({ response: 0 })
    await Promise.resolve()
    await Promise.resolve()
    expect(x.requestRestart).not.toHaveBeenCalled()
  })

  test('still offers recovery when the diagnostic file cannot be written', async () => {
    const x = setup()
    const handle = createRendererFailureHandler({
      filePath: x.directory, appVersion: '0.15.3',
      getLocale: () => 'en', showMessageBox: x.showMessageBox,
      requestRestart: x.requestRestart, onError: x.onError
    })
    handle(x.window, details, false)
    await vi.waitFor(() => expect(x.showMessageBox).toHaveBeenCalledOnce())
    expect(x.onError).toHaveBeenCalledOnce()
    expect(x.requestRestart).not.toHaveBeenCalled()
  })
})
