import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { verifyElectronLocales } from '../../scripts/verify-electron-locales.mjs'

test('locale audit rejects empty, missing, or changed packs and accepts exact full data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-electron-locale-audit-'))
  try {
    const source = join(root, 'source'), packaged = join(root, 'packaged')
    await mkdir(source); await mkdir(packaged)
    const names = ['en-US.pak', 'en-GB.pak', 'zh-CN.pak', 'zh-TW.pak', 'ja.pak']
    for (const name of names) await writeFile(join(source, name), name)
    await assert.rejects(verifyElectronLocales(source, packaged), /locale packs differ/)
    for (const name of names.slice(0, -1)) await writeFile(join(packaged, name), name)
    await assert.rejects(verifyElectronLocales(source, packaged), /locale packs differ/)
    await writeFile(join(packaged, names.at(-1)), 'changed')
    await assert.rejects(verifyElectronLocales(source, packaged), /contents differ/)
    await writeFile(join(packaged, names.at(-1)), names.at(-1))
    assert.equal(await verifyElectronLocales(source, packaged), names.length)
  } finally { await rm(root, { recursive: true, force: true }) }
})
