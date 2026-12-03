// check-events.mjs — falla el build si la agenda curada tiene datos inválidos.
// Sin esto, un endDate invertido esconde el evento en silencio y el sitio
// publica una agenda incompleta sin avisar a nadie.
import { validateEvents, EVENTS } from '../src/events.js'

const problems = validateEvents()
if (problems.length) {
  console.error('✗ agenda de eventos inválida (' + problems.length + '):')
  for (const p of problems) console.error('  · ' + p)
  process.exit(1)
}
console.log('✓ eventos OK · ' + EVENTS.length + ' curados')
