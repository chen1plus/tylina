import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolvePackagedRuntime } from '../benchmarks/electron/packaged-runtime.mjs'

const required = ['en-US.pak', 'en-GB.pak', 'zh-CN.pak', 'zh-TW.pak']
async function listPaks(directory) {
  return (await readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.pak'))
    .map(entry => entry.name).sort()
}

export async function verifyElectronLocales(sourceDirectory, packagedDirectory) {
  const expected = await listPaks(sourceDirectory)
  const actual = await listPaks(packagedDirectory)
  // The matching, unpruned Electron distribution is the reference, not a
  // hard-coded subset of our interface translation languages.
  assert.ok(required.every(name => expected.includes(name)),
    'The reference Electron locale directory is missing required locale packs')
  assert.deepEqual(actual, expected, 'Packaged Electron locale packs differ from the full reference distribution')
  const hash = async file => {
    const bytes = await readFile(file)
    assert.ok(bytes.length > 0, 'Electron locale pack is empty')
    return createHash('sha256').update(bytes).digest('hex')
  }
  for (const name of expected) {
    assert.equal(await hash(join(packagedDirectory, name)), await hash(join(sourceDirectory, name)),
      `Packaged Electron locale contents differ: ${name}`)
  }
  return actual.length
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repoRootPath = fileURLToPath(new URL('../', import.meta.url))
  const defaultInstallPath = dirname(resolvePackagedRuntime({ repoRootPath }).executablePath)
  const [installPath = defaultInstallPath, sourceDirectory = join(
    repoRootPath, 'apps', 'desktop', 'node_modules', 'electron', 'dist', 'locales'
  )] = process.argv.slice(2)
  const count = await verifyElectronLocales(sourceDirectory, join(installPath, 'locales'))
  console.log(`Verified all ${count} packaged Electron locale packs against the reference distribution.`)
}
