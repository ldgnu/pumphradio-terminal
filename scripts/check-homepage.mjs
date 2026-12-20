import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')
const home = await read('../dist/index.html')
const doc = new JSDOM(home).window.document
assert.match(doc.title, /radio electrónica online desde Córdoba/i)
assert.equal(doc.querySelectorAll('main h1').length, 1)
assert.equal(doc.querySelector('#btn-play').textContent.trim(), 'Escuchar en vivo')
assert.ok(doc.querySelector('#btn-play').compareDocumentPosition(doc.querySelector('.now-panel')) & doc.defaultView.Node.DOCUMENT_POSITION_FOLLOWING)
const canonical = doc.querySelector('link[rel=canonical]').href
const sitemap = new JSDOM(await read('../dist/sitemap.xml'), { contentType: 'text/xml' }).window.document
assert.equal(sitemap.querySelector('loc').textContent, canonical)
assert.ok((await read('../dist/robots.txt')).includes(`Sitemap: ${new URL('sitemap.xml', canonical)}`))
assert.equal(JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent).url, canonical)

const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
try {
  const { initBoot } = await server.ssrLoadModule('/src/ui/boot.js')
  const run = async (seen, reduced) => {
    const { window } = new JSDOM(home, { url: canonical })
    for (const [key, value] of Object.entries({ window, document: window.document, sessionStorage: window.sessionStorage, localStorage: window.localStorage })) {
      globalThis[key] = value
    }
    window.matchMedia = () => ({ matches: reduced })
    if (seen) window.sessionStorage.setItem('pumphradio_intro_seen', '1')
    const started = performance.now()
    await new Promise(resolve => initBoot(resolve))
    assert.equal(window.document.getElementById('boot'), null)
    const elapsed = performance.now() - started
    if (seen || reduced) assert.ok(elapsed < 200, `Se esperaba saltear la intro: ${elapsed} ms`)
    else {
      assert.ok(elapsed < 1500, `La intro excedió su límite: ${elapsed} ms`)
      assert.equal(window.sessionStorage.getItem('pumphradio_intro_seen'), '1')
    }
    window.close()
  }
  await run(false, false)
  await run(true, false)
  await run(false, true)
} finally {
  await server.close()
}
console.log('✓ portada: SEO, escuchar visible antes del detalle e intro breve/saltable')
