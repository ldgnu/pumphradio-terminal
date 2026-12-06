#!/usr/bin/env node
/**
 * check-news.mjs — verifica que public/news.json esté sano ANTES de publicar.
 *
 * Por qué existe (trampa real, 2026-12-04): `fetch-news.mjs` reescribe el JSON
 * con los títulos originales en inglés y NO traduce; la traducción es un paso
 * aparte (`translate.mjs`). Si una corrida hace solo el fetch y commitea, el
 * sitio publica 80 noticias en inglés y nadie se entera hasta que alguien
 * mira el panel. Este check corta eso en el build.
 *
 * NO se usa para fallar por traducción en CI: en GitHub Actions no hay key del
 * gateway y gtx bloquea IPs de runners, así que exigir 100% es imposible ahí.
 * Por eso el build SOLO valida estructura e idioma ya presente, y el umbral de
 * español se controla con `--require-es` (uso local / cron, no CI).
 *
 * Uso:
 *   node scripts/check-news.mjs                 → estructura (apto para el build)
 *   node scripts/check-news.mjs --require-es    → además exige 100% en español
 *   node scripts/check-news.mjs --min-es 0.9    → exige al menos 90% en español
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const FILE = join(ROOT, 'public', 'news.json')

const args = process.argv.slice(2)
const requireEs = args.includes('--require-es')
const minEsArg = args.indexOf('--min-es')
const minEs = minEsArg >= 0 ? Number(args[minEsArg + 1]) : (requireEs ? 1 : 0)

const problems = []
let data
try {
  data = JSON.parse(readFileSync(FILE, 'utf8'))
} catch (e) {
  console.error(`✗ ${FILE} no es JSON válido: ${e.message}`)
  process.exit(1)
}

const items = Array.isArray(data.items) ? data.items : null
if (!items) {
  console.error('✗ news.json no tiene un array "items"')
  process.exit(1)
}
if (!items.length) {
  console.error('✗ news.json no tiene noticias')
  process.exit(1)
}

// --- Estructura: cada item necesita lo mínimo para renderizarse ---
const REQUIRED = ['title', 'link', 'date']
items.forEach((it, i) => {
  for (const k of REQUIRED) {
    if (!it[k] || typeof it[k] !== 'string' || !it[k].trim()) {
      problems.push(`item ${i}: falta "${k}"`)
    }
  }
  if (it.date && Number.isNaN(new Date(it.date).getTime())) {
    problems.push(`item ${i}: fecha inválida (${it.date})`)
  }
  if (it.link && !/^https?:\/\//.test(it.link)) {
    problems.push(`item ${i}: link no es http(s) (${String(it.link).slice(0, 40)})`)
  }
})

// Links duplicados: el mismo post entrando por 2 feeds distintos.
const seen = new Map()
items.forEach((it, i) => {
  const key = String(it.link || '').split('?')[0]
  if (!key) return
  if (seen.has(key)) problems.push(`item ${i}: link duplicado con item ${seen.get(key)}`)
  else seen.set(key, i)
})

// --- Idioma ---
const es = items.filter((it) => it.lang === 'es').length
const pct = es / items.length
if (minEs > 0 && pct < minEs) {
  const pctTxt = (pct * 100).toFixed(1)
  const need = (minEs * 100).toFixed(0)
  const sinTraducir = items.filter((it) => it.lang !== 'es').length
  problems.push(`${sinTraducir} de ${items.length} noticias sin traducir (${pctTxt}% en es, se exige ${need}%) — ¿corriste translate.mjs?`)
}

if (problems.length) {
  console.error(`✗ news.json inválido (${problems.length} problema/s):`)
  for (const p of problems.slice(0, 15)) console.error('  · ' + p)
  if (problems.length > 15) console.error(`  · … y ${problems.length - 15} más`)
  process.exit(1)
}

console.log(`✓ news OK · ${items.length} noticias · ${es}/${items.length} en es`)
