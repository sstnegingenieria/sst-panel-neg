/**
 * ACTO 1b · Retirar de la cola lo que HOY no entraría por la puerta.
 *
 * El criterio NO vive acá: se importa del repo el clasificador REAL
 * (`clasificarProceso` vía `sigueCalificandoHoy`), el mismo que corre en la
 * ingesta. Una copia del criterio en un script sería una segunda
 * implementación, y el acto podría retirar cosas que la clasificación sí
 * reconoce.
 *
 * ── EL CRITERIO CAMBIÓ EL 10-dic-2026 (instrucción 25, opción 1) ────────────
 * Antes preguntaba solo `coincideVocabulario(objeto).coincide` — el léxico a
 * secas sobre el texto libre. Pero la ingesta admite por «código O texto», así
 * que el retiro tiraba todo lo que entró por CÓDIGO y cuyo texto no pega.
 * Medido en la ventana de 12 meses (PR #329): 4.017 procesos fallaban esa
 * pregunta y 3.855 de ellos tienen clase en el RUP de NEG. Ahora el retiro
 * pregunta lo mismo que la entrada.
 *
 * Motivo `RUIDO_LEXICO`, que significa exactamente esto: un defecto del
 * INSTRUMENTO. `FUERA_DE_ALCANCE` diría que el léxico acertó y no lo
 * queríamos, y haría que la métrica mienta sobre el léxico.
 *
 * NO toca donde una persona ya trabajó: el léxico se equivocó al traerlo, y
 * retirarlo borraría el trabajo de alguien para tapar nuestro error.
 *
 * ── USO ─────────────────────────────────────────────────────────────────────
 *   node functions-radar/acto.mjs 1b-ruido-lexico
 *   AUTOR_UID=<uid> node functions-radar/acto.mjs 1b-ruido-lexico --apply
 */
import {
  planRetirarPorLexico, sigueCalificandoHoy,
} from '../../src/utils/sigp/actosRadar'
import {
  TERMINOS_NEG, NEGATIVOS_NEG, VOCABULARIO_NEG_VERSION,
  // El criterio VIEJO. Se importa SOLO para contrastar en el dry-run cuántos
  // documentos cambian de lado; no decide nada.
  coincideVocabulario,
} from '../../src/types/sigp/vocabularioNeg'
import { clasificarProceso } from '../../src/utils/sigp/secopMapeo'
import {
  APLICAR, arranque, cierreDryRun, cierreApply,
  escribirLotes, verificarReleyendo, traerTodos, esDelRadarDoc,
  radarCrudo, textoCrudo,
} from './_comun'

const ACTO = '1b-ruido-lexico'

export async function main(): Promise<void> {
  const { db, autor, ahora } = arranque('ACTO 1b · RETIRAR LO QUE HOY NO ENTRARÍA POR LA PUERTA')
  console.log(`  léxico      ${VOCABULARIO_NEG_VERSION} (el del repo, no una copia)`)
  console.log('  criterio    el de la PUERTA DE ENTRADA: código O texto (instrucción 25)')
  console.log('')

  const delRadar = (await traerTodos(db)).filter(esDelRadarDoc)
  console.log(`  documentos del radar            ${delRadar.length}`)

  // ── LOS DOCUMENTOS, MAPEADOS UNA VEZ ─────────────────────────────────────
  // Se arman aparte porque el dry-run planea DOS VECES sobre los mismos
  // documentos: con el criterio nuevo y con el viejo. Mapear dos veces
  // invitaría a que las dos pasadas difieran en algo que no es el criterio.
  const docs = (
    delRadar.map(d => ({
      id: d.id,
      objeto: textoCrudo(d.objeto),
      estado: textoCrudo(d.estado),
      // El código con el que nació: sin esto el criterio solo podría mirar el
      // texto, que era el defecto.
      categoria_unspsc: textoCrudo(d.categoria_unspsc) || null,
      // Va para que el SELLO DEL TRIAGE opere: descartar una fila del radar
      // que esta en `detectada` ES el triage de esa fila.
      radar: radarCrudo(d),
      override_manual: d.override_manual,
      oferta_neg: d.oferta_neg,
      manifestaciones: d.manifestaciones,
    }))
  )

  const plan = planRetirarPorLexico(
    docs,
    (objeto, categoria) =>
      sigueCalificandoHoy(categoria, objeto, TERMINOS_NEG, NEGATIVOS_NEG),
    'RUIDO_LEXICO',
    autor,
    ahora,
  )

  // ── EL CRITERIO VIEJO, SOBRE LOS MISMOS DOCUMENTOS ───────────────────────
  //
  // No se reimplementan las guardas (estado, huella de persona, objeto vacío):
  // se le pide al MISMO planificador con la decisión vieja, y se comparan los
  // conjuntos de ids. Cualquier otra forma de contar sería una segunda
  // implementación de las guardas, y contaría distinto que el acto real.
  const planViejo = planRetirarPorLexico(
    docs,
    objeto => coincideVocabulario(objeto).coincide,
    'RUIDO_LEXICO',
    autor,
    ahora,
  )
  const idsNuevo = new Set(plan.patches.map(p => p.id))
  const idsViejo = new Set(planViejo.patches.map(p => p.id))
  const conserva = planViejo.patches.filter(p => !idsNuevo.has(p.id))
  const retiraDeMas = plan.patches.filter(p => !idsViejo.has(p.id))

  console.log('')
  console.log('  PLAN')
  console.log(`    se retiran                    ${plan.patches.length}`)
  console.log(`    siguen calificando            ${plan.siguen}`)
  console.log(`    ya avanzaron de estado        ${plan.fuera_de_juego}`)
  console.log('')
  if (plan.intocables.length > 0) {
    console.log(`  LA GUARDA OPERÓ en ${plan.intocables.length}: hay trabajo de una persona, NO se tocan:`)
    for (const i of plan.intocables) console.log(`      ${i.id}  (${i.por.join(', ')})`)
    console.log('')
  }
  // ── POR QUÉ SE RETIRA CADA UNO, Y LAS DOS CIFRAS QUE HAY QUE MIRAR ───────
  // El criterio nuevo cambia el conjunto en LAS DOS direcciones, y un total
  // solo las taparía. Estas dos líneas son el objetivo medible de la
  // instrucción 25 y lo que se revisa antes de autorizar el `--apply`.
  const porSenal = new Map<string, number>()
  let conCodigoEnFamilia = 0
  let ampliacion = 0
  for (const p of plan.patches) {
    const d = delRadar.find(x => x.id === p.id)
    const c = clasificarProceso(
      textoCrudo(d?.categoria_unspsc) || null, textoCrudo(d?.objeto),
      TERMINOS_NEG, undefined, NEGATIVOS_NEG,
    )
    porSenal.set(c.senal, (porSenal.get(c.senal) ?? 0) + 1)
    if (c.origen_codigo !== null) conCodigoEnFamilia++
    if (c.descartado_con_texto_coincidente) ampliacion++
  }
  // ── LOS DOS NÚMEROS DE LA INSTRUCCIÓN 26, SIN FUNDIRLOS ──────────────────
  const senalDe = (id: string) => {
    const d = delRadar.find(x => x.id === id)
    return clasificarProceso(
      textoCrudo(d?.categoria_unspsc) || null, textoCrudo(d?.objeto),
      TERMINOS_NEG, undefined, NEGATIVOS_NEG,
    )
  }
  const cuentaPorSenal = (ids: readonly { id: string }[]) => {
    const m = new Map<string, number>()
    for (const p of ids) {
      const s = senalDe(p.id).senal
      m.set(s, (m.get(s) ?? 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }

  console.log('  ══ LOS DOS NÚMEROS (instrucción 26) ══════════════════════════')
  console.log('')
  console.log(`  (a) el criterio nuevo CONSERVA y el viejo retiraba:  ${conserva.length}`)
  console.log('      Es la corrección que se buscaba: trabajo de NEG que entró')
  console.log('      por código y cuyo texto libre no está en el léxico.')
  for (const [s, n] of cuentaPorSenal(conserva)) {
    console.log(`        ${String(s).padEnd(34)}${String(n).padStart(6)}`)
  }
  console.log('')
  console.log(`  (b) el criterio nuevo RETIRA y el viejo conservaba:  ${retiraDeMas.length}`)
  console.log('      Es la AMPLIACIÓN: código fuera de las familias del radar')
  console.log('      con texto que sí pegaba. Hoy no entrarían por la puerta.')
  for (const [s, n] of cuentaPorSenal(retiraDeMas)) {
    console.log(`        ${String(s).padEnd(34)}${String(n).padStart(6)}`)
  }
  console.log('')
  console.log(`      el criterio viejo retiraba ${planViejo.patches.length}; el nuevo retira ${plan.patches.length}`)
  console.log('')

  if (plan.patches.length > 0) {
    console.log('  POR QUÉ se retira cada uno:')
    for (const [s, n] of [...porSenal.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`      ${String(s).padEnd(32)}${String(n).padStart(6)}`)
    }
    console.log('')
    console.log(`  CONTROL — entraron por CÓDIGO reconocido y aun así se retiran: ${conCodigoEnFamilia}`)
    console.log('      (objetivo de la instrucción 25: debe ser 0)')
    console.log(`  CONTROL — marcados descartado_con_texto_coincidente: ${ampliacion}`)
    console.log('      (debe coincidir con (b); si no, una de las dos cuentas miente)')
    console.log('')
  }

  if (conserva.length > 0) {
    console.log('  LO QUE EL CRITERIO NUEVO RESCATA (objeto recortado a 120):')
    for (const p of conserva) console.log(`      ${p.porque}`)
    console.log('')
  }

  console.log('  Lo que se va a retirar:')
  for (const p of plan.patches) console.log(`      ${p.porque}`)
  console.log('')

  if (!APLICAR) return cierreDryRun(ACTO)
  if (plan.patches.length === 0) {
    console.log('  Nada que escribir.\n')
    return
  }

  const escritos = await escribirLotes(db, plan.patches)
  const ver = await verificarReleyendo(db, plan.patches.map(p => p.id), doc =>
    doc.estado === 'descartada'
    && doc.motivo_descarte === 'RUIDO_LEXICO'
    && doc.activa === false)
  cierreApply(escritos, ver)
}
