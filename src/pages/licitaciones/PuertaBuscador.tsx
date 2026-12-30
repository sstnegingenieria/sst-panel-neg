// LA PUERTA DE ENTRADA — recibe un turno de lectura del buscador público.
//
// La extensión lee y entrega; el panel valida, muestra y escribe. Esta pantalla
// es la mitad visible de esa frase. Lo que decide vive en `puertaLote.ts` y lo
// que construye en `puertaEscritura.ts`, los dos puros y probados: acá no se
// vuelve a decidir nada, para que no haya dos criterios.
//
// ── POR QUÉ LA PERSONA CONFIRMA, Y NO SE ESCRIBE SOLO ──────────────────────
// Porque el lote viene de una página que nadie controla y porque el filtro se
// equivoca. La confirmación no es una cortesía: es el punto donde alguien se
// hace responsable de lo que entra, y queda firmado en cada documento
// (`puerta.confirmado_por`).
//
// Única excepción: un proceso que YA está y figura «por confirmar» queda
// confirmado al llegar el turno que lo encuentra. No crea nada y se puede
// deshacer en su ficha.
//
// Con «Confirmar» bloqueado esta pantalla NO escribe nada ni manda el acuse: es
// el modo prueba, y «nada se guarda» tiene que ser cierto.
//
// ── EL MENSAJE ES DATO, NUNCA INSTRUCCIÓN ──────────────────────────────────
// Se acepta un mensaje solo si viene de ESTA ventana y de ESTE origen, y solo
// si el `type` es el del contrato. Aun así, su contenido es dato: ningún campo
// del lote decide qué hace esta pantalla, ni se pinta como HTML. Los textos
// del buscador se renderizan como texto de React —que escapa— y nada acá
// construye marcado a partir de ellos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Timestamp, doc, runTransaction } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from '../../components/shared/Toast'
import { useLicitaciones } from '../../hooks/sigp/useLicitaciones'
import {
  planearLote, indicePorNoticeUid, fichasDelMensaje, confirmadosPorElLote,
  EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO, fechasPorActualizar,
  type PlanLote, type Renglon, type DocExistente, type FichasLeidas, type FichaLeida,
} from '../../utils/sigp/puertaLote'
import { sinConfirmarEnSecop } from '../../utils/sigp/publicacionSecop'
import {
  desmintieronAlBuscador, patchConfirmacionDelBuscador,
} from '../../utils/sigp/confirmacionBuscador'
import { fraseDeCorte, huecosDelLote } from '../../utils/sigp/avisosDelTurno'
import type { Licitacion } from '../../types/sigp/licitacion'
import { diaEnBogota, isoEnBogota } from '../../utils/sigp/calendarioColombia'
import { construirLicitacionDePuerta, docIdPuerta } from '../../utils/sigp/puertaEscritura'
import { fechaEnPalabras } from '../../utils/sigp/bandejaLicitaciones'

/** Los únicos `type` que esta pantalla reconoce. Nada más se mira. */
const TIPO_LOTE = 'NEG_SABUESO_LOTE_V1'
const TIPO_LISTO = 'NEG_SABUESO_PANEL_LISTO_V1'
const TIPO_ACUSE = 'NEG_SABUESO_ACUSE_V1'
/** Las fichas: el panel pide (la extensión las abre, con pausas y tope). */
const TIPO_PEDIR_FICHAS = 'NEG_SABUESO_PEDIR_FICHAS_V1'
const TIPO_FICHAS = 'NEG_SABUESO_FICHAS_V1'


const fmt = (n: number) => n.toLocaleString('es-CO')

export default function PuertaBuscador() {
  const { user } = useAuth()
  const { licitaciones, cargada, recargar } = useLicitaciones(true)
  const [plan, setPlan] = useState<PlanLote | null>(null)
  const [dudasAdmitidas, setDudasAdmitidas] = useState<Set<number>>(new Set())
  const [guardando, setGuardando] = useState(false)
  const [escrito, setEscrito] = useState<
    { creados: number, actualizados: number, turno: string } | null>(null)
  // Las fichas que la extensión ya leyó, y el lote crudo para volver a
  // planearlo con ellas. El lote se guarda tal cual llegó: re-planear es
  // correr el MISMO `planearLote` con un dato más, no parchear el plan.
  const [fichas, setFichas] = useState<FichasLeidas>({})
  const [pidiendoFichas, setPidiendoFichas] = useState(false)
  const [fichasMotivo, setFichasMotivo] = useState<string | null>(null)
  const loteCrudo = useRef<Record<string, unknown> | null>(null)
  /** Lo del lote que se muestra y el plan no trae. */
  const [turno, setTurno] = useState<{ manual: boolean, aMano: number, huecos: string[] }>(
    { manual: false, aMano: 0, huecos: [] })
  const [cerrado, setCerrado] = useState(false)
  // El turno ya acusado. Sin esto, un lote reenviado se volvería a mostrar
  // encima del resultado que la persona acaba de ver.
  const turnoAcusado = useRef<string | null>(null)

  // El índice de lo que YA está. Se arma una vez por carga: es lo único que la
  // puerta necesita de la bandeja. `objeto` y `estado` entran porque la regla
  // de republicados los necesita para saber si el proceso sigue vivo.
  const bandeja = useMemo(() => indicePorNoticeUid(
    licitaciones.map((l): DocExistente => ({
      id: l.id,
      numero_proceso: l.numero_proceso ?? '',
      entidad: l.entidad?.nombre ?? '',
      url_proceso: l.url_proceso ?? null,
      objeto: l.objeto ?? null,
      estado: l.estado,
      motivo_descarte: l.motivo_descarte ?? null,
      cierre_iso: l.cronograma?.cierre?.toDate?.().toISOString() ?? null,
    })),
  ), [licitaciones])

  const recibir = useCallback((datos: unknown) => {
    if (datos === null || typeof datos !== 'object') return
    const d = datos as Record<string, unknown>

    // Las fichas del turno que se está mirando. De otro turno no se aceptan:
    // una dirección pegada al proceso equivocado es peor que no tenerla.
    if (d.type === TIPO_FICHAS) {
      setPidiendoFichas(false)
      const crudo = loteCrudo.current
      if (crudo === null || d.turno_id !== crudo.turno_id) return
      const leidas = fichasDelMensaje(d)
      setFichas(leidas)
      setPlan(planearLote(crudo, bandeja, leidas))
      setDudasAdmitidas(new Set())
      const faltan = Array.isArray(d.no_leidas) ? d.no_leidas.length : 0
      setFichasMotivo(
        d.ok === false || typeof d.motivo === 'string'
          ? `La lectura se detuvo (${String(d.motivo ?? 'sin motivo')}). `
            + `Llegaron ${Object.keys(leidas).length}.`
          : faltan > 0
            ? `Llegaron ${Object.keys(leidas).length}; ${faltan} no se leyeron.`
            : null)
      return
    }

    if (d.type !== TIPO_LOTE) return
    const p = planearLote(d, bandeja)
    if (turnoAcusado.current !== null && p.turno_id === turnoAcusado.current) return
    loteCrudo.current = d
    setFichas({})
    setFichasMotivo(null)
    setPidiendoFichas(false)
    setPlan(p)
    setTurno({
      manual: d.manual === true,
      aMano: typeof d.agregadas_a_mano === 'number' ? d.agregadas_a_mano : 0,
      huecos: huecosDelLote(d),
    })
    setDudasAdmitidas(new Set())
    setEscrito(null)
    setCerrado(false)
  }, [bandeja])

  /**
   * Pedirle a la extensión que ABRA las fichas sugeridas. Quien las abre es
   * ella —con sus pausas y su tope de 8 por turno—; el panel solo dice cuáles
   * valen la pena, que es el reparto del contrato.
   *
   * La respuesta llega una sola vez, al final, y no se reenvía: si se cierra
   * esta pantalla mientras tanto, se pierde. Por eso la pantalla avisa que
   * tarda y no promete nada que no pueda cumplir.
   */
  const pedirFichas = () => {
    if (plan === null || plan.fichas_sugeridas.length === 0) return
    setPidiendoFichas(true)
    setFichasMotivo(null)
    window.postMessage({
      type: TIPO_PEDIR_FICHAS,
      turno_id: plan.turno_id,
      ids: plan.fichas_sugeridas,
    }, window.location.origin)
  }

  useEffect(() => {
    // La bandeja tiene que estar leída antes de juzgar un lote: con el índice a
    // medias, todo parecería nuevo y se crearían duplicados en masa.
    if (!cargada) return
    const alLlegar = (e: MessageEvent) => {
      if (e.source !== window) return
      if (e.origin !== window.location.origin) return
      recibir(e.data)
    }
    window.addEventListener('message', alLlegar)
    // Avisar que el panel escucha va DESPUÉS de montar el oyente, nunca antes:
    // al revés, la extensión podría contestar al vacío.
    window.postMessage({ type: TIPO_LISTO }, window.location.origin)
    return () => window.removeEventListener('message', alLlegar)
  }, [cargada, recibir])

  const alternarDuda = (i: number) => {
    setDudasAdmitidas(prev => {
      const s = new Set(prev)
      if (s.has(i)) s.delete(i)
      else s.add(i)
      return s
    })
  }

  // Los «por confirmar» que este turno encontró publicados.
  const encontrados = useMemo(
    () => (plan === null ? [] : confirmadosPorElLote(plan, licitaciones)),
    [plan, licitaciones])

  // Se confirman solos, sin esperar el clic del turno. En modo prueba, no.
  const yaConfirmados = useRef(new Set<string>())
  const [confirmados, setConfirmados] = useState<{ id: string, numero: string }[]>([])
  useEffect(() => {
    if (!EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO || !user?.uid) return
    const actor = { uid: user.uid, nombre: user.nombre }
    for (const c of encontrados) {
      if (yaConfirmados.current.has(c.id)) continue
      yaConfirmados.current.add(c.id)
      const hoy = isoEnBogota(new Date())
      // Se relee: la lista es la de cuando se abrió la pantalla, y alguien
      // pudo haber respondido después.
      void runTransaction(db, async (tx) => {
        const ref = doc(db, 'licitaciones', c.id)
        const actual = (await tx.get(ref)).data() as Licitacion | undefined
        if (!actual || !sinConfirmarEnSecop(actual) || desmintieronAlBuscador(actual)) {
          return false
        }
        tx.update(ref, patchConfirmacionDelBuscador(
          actual, actor, Timestamp.now(), hoy, c.url_ficha))
        return true
      })
        .then(escrito => {
          if (escrito) setConfirmados(v => [...v, { id: c.id, numero: c.numero_proceso }])
        })
        .catch(() => {
          yaConfirmados.current.delete(c.id)
          toast(`No se pudo confirmar ${c.numero_proceso}`, 'error')
        })
    }
  }, [encontrados, user?.uid, user?.nombre])

  /**
   * Un turno sin nada que crear también se acusa, cuando la persona lo vio y lo
   * cierra: sin acuse la extensión volvería a leer desde la misma fecha.
   */
  const cerrarTurno = () => {
    if (plan === null || !EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO) return
    turnoAcusado.current = plan.turno_id
    window.postMessage(
      { type: TIPO_ACUSE, turno_id: plan.turno_id }, window.location.origin)
    setCerrado(true)
  }

  const confirmar = async () => {
    if (!user?.uid || plan === null || plan.rechazado) return
    // El bloqueo no vive solo en el `disabled` del botón: un botón deshabilitado
    // es una cortesía de la pantalla, y esto es una condición del dato.
    if (!EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO) return
    setGuardando(true)
    const ahora = Timestamp.now()
    const aCrear = plan.renglones
      .map((r, i) => ({ r, i }))
      .filter(({ r, i }) =>
        r.destino === 'nace'
        || (r.destino === 'por_verificar' && dudasAdmitidas.has(i)
          && r.fila?.notice_uid != null))

    let creados = 0
    let actualizados = 0
    let yaEstaban = 0
    let fallidos = 0
    // De lo que ya estaba solo se corre el plazo, y solo hacia adelante. Se
    // relee dentro de la transacción: alguien pudo haberlo corregido ya.
    for (const c of fechasPorActualizar(plan)) {
      try {
        const cambio = await runTransaction(db, async (tx) => {
          const ref = doc(db, 'licitaciones', c.id)
          const actual = (await tx.get(ref)).data() as Licitacion | undefined
          const guardada = actual?.cronograma?.cierre?.toMillis?.() ?? null
          const nueva = Date.parse(c.ahora)
          if (!actual || (guardada !== null && guardada >= nueva)) return false
          tx.update(ref, {
            'cronograma.cierre': Timestamp.fromMillis(nueva),
            actualizado_por: user.uid,
            actualizado_en: ahora,
          })
          return true
        })
        if (cambio) actualizados++
      } catch {
        fallidos++
      }
    }
    for (const { r, i } of aCrear) {
      const ntc = r.fila!.notice_uid!
      const id = docIdPuerta(ntc)
      try {
        const nuevo = construirLicitacionDePuerta(
          { renglon: r, admitido_con_duda: dudasAdmitidas.has(i) },
          plan, user.uid, ahora,
        )
        // TRANSACCIÓN con lectura previa, y no un `setDoc` a secas: un `setDoc`
        // sobre un documento existente cuenta como `update` y PISARÍA lo que
        // haya — incluido el trabajo que alguien ya hizo sobre ese proceso.
        // Acá, si ya existe, se aborta y se cuenta como «ya estaba».
        await runTransaction(db, async (tx) => {
          const ref = doc(db, 'licitaciones', id)
          const previo = await tx.get(ref)
          if (previo.exists()) throw new Error('YA_EXISTE')
          tx.set(ref, nuevo)
        })
        creados++
      } catch (e) {
        if ((e as Error).message === 'YA_EXISTE') yaEstaban++
        else fallidos++
      }
    }

    setGuardando(false)
    // Sin acuse: la ventana no avanza y el botón queda para reintentar (lo que
    // sí se creó se cuenta como «ya estaba»).
    if (fallidos > 0) {
      toast(`Se crearon ${creados}; ${fallidos} no se pudieron guardar. Vuelva a confirmar.`, 'error')
      return
    }
    setEscrito({ creados, actualizados, turno: plan.turno_id })
    turnoAcusado.current = plan.turno_id
    // El acuse va DESPUÉS de escribir. El contrato es explícito: sin acuse la
    // ventana de búsqueda no avanza y el turno siguiente vuelve a buscar desde
    // la misma fecha. Acusar antes de escribir perdería un turno entero.
    window.postMessage(
      { type: TIPO_ACUSE, turno_id: plan.turno_id }, window.location.origin)

    if (yaEstaban > 0) {
      toast(`Se crearon ${creados}; ${yaEstaban} ya existían`)
    } else {
      toast(`Se crearon ${creados} ${creados === 1 ? 'proceso' : 'procesos'}`)
    }
    void recargar()
  }

  const porNacer = plan === null ? 0 : plan.renglones.filter(r => r.destino === 'nace').length
  const dudasElegidas = dudasAdmitidas.size
  const plazos = plan === null ? 0 : fechasPorActualizar(plan).length
  const leidas = Object.keys(fichas).length

  return (
    <div className="space-y-5 max-w-5xl">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-gray-900">
            Procesos nuevos del buscador
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            La extensión lee el buscador público y entrega lo leído. Acá se revisa
            y se confirma: nada se crea sin que alguien diga que sí.
          </p>
        </div>
        <Link to="/licitaciones" className="text-sm text-brand-700 hover:underline shrink-0">
          ← Bandeja
        </Link>
      </header>

      {!cargada && (
        <p className="text-sm text-gray-500">Leyendo la bandeja…</p>
      )}

      {cargada && plan === null && (
        <div className="bg-white border rounded-lg p-6">
          <p className="text-sm text-gray-700">
            Esperando un turno de lectura. Oprima el ícono de la extensión en la
            barra del navegador: ella abre el buscador público de SECOP y hace la
            búsqueda sola. Al terminar, lo leído aparece acá.
          </p>
          <p className="text-xs text-gray-500 mt-3">
            La bandeja tiene {fmt(licitaciones.length)} procesos cargados para
            comparar.
          </p>
        </div>
      )}

      {plan !== null && plan.rechazado && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-5">
          <p className="font-medium text-red-800">No se recibió nada</p>
          <p className="text-sm text-red-700 mt-1">{plan.motivo_rechazo}</p>
        </div>
      )}

      {plan !== null && !plan.rechazado && (
        <>
          <div className="bg-white border rounded-lg p-5">
            <p className="text-lg font-display font-semibold text-gray-900">
              {plan.resumen}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Turno {plan.turno_id}
              {turno.manual && ' · enviado a mano desde SECOP: no cuenta como turno'}
              {turno.aMano > 0 && ` · incluye ${fmt(turno.aMano)} filas enviadas a mano`}
            </p>
            {/* Se detuvo antes de terminar: qué pasó y qué hacer. */}
            {plan.falla !== null && (
              <p className={`text-sm border rounded px-3 py-2 mt-3 ${
                plan.falla === 'estructura_cambiada'
                  ? 'text-red-800 bg-red-50 border-red-200'
                  : 'text-amber-800 bg-amber-50 border-amber-200'}`}>
                {fraseDeCorte(plan.falla)}
              </p>
            )}
            {turno.huecos.length > 0 && (
              <ul className="text-sm text-amber-800 bg-amber-50 border border-amber-200
                rounded px-3 py-2 mt-3 space-y-1">
                {turno.huecos.map(h => <li key={h}>{h}</li>)}
              </ul>
            )}
            {/* Tres lecturas distintas de un turno en cero, y cada una dice
                lo suyo: gris = tranquilo, rojo = roto, ámbar = no se sabe.
                Ver el bloque de `sin_novedades` en `puertaLote.ts`. */}
            {plan.leidos === 0 && plan.sin_novedades && (
              <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200
                rounded px-3 py-2 mt-3">
                Sin procesos nuevos{plan.cubierto_desde_iso !== null
                  && ` desde el ${fechaEnPalabras(plan.cubierto_desde_iso.slice(0, 10))}`}. El buscador
                respondió bien: no hay nada que revisar.
              </p>
            )}
            {plan.leidos === 0 && !plan.sin_novedades && plan.falla === null && (
              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200
                rounded px-3 py-2 mt-3">
                El turno volvió en cero y no dijo por qué. Puede ser que no haya nada
                nuevo, o que el buscador haya cambiado: si se repite, hay que mirarlo.
              </p>
            )}
          </div>

          {confirmados.length > 0 && (
            <p className="bg-brand-50 border border-brand-200 rounded-lg p-4 text-sm text-brand-800">
              Estaban por confirmar y el buscador los encontró: quedaron como publicados,
              con su enlace. Se puede deshacer en la ficha de cada uno:{' '}
              {confirmados.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ' · '}
                  <Link to={`/licitaciones/${c.id}`} className="underline">{c.numero}</Link>
                </span>
              ))}
            </p>
          )}

          {!EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO && encontrados.length > 0 && (
            <p className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm text-gray-700">
              Se marcaría publicado (están por confirmar y el buscador los encontró):{' '}
              {encontrados.map(c => c.numero_proceso).join(' · ')}
            </p>
          )}

          {/* ── LAS FICHAS DEL TURNO ──────────────────────────────────────
              La extensión lee como máximo 8 por turno y el panel decide
              cuáles: primero las dudas de zona, después los nuevos, para saber
              si ya tienen dueño. Lo leído se muestra ficha por ficha. */}
          {(plan.fichas_sugeridas.length > 0 || leidas > 0) && (
            <div className="bg-white border rounded-lg p-4">
              {leidas === 0 ? (
                <>
                  <p className="text-sm text-gray-800">
                    <strong>{fmt(plan.fichas_sugeridas.length)}</strong>{' '}
                    {plan.fichas_sugeridas.length === 1 ? 'proceso vale' : 'procesos valen'}{' '}
                    la pena de abrir: la ficha dice dónde es, si ya tiene adjudicado y
                    hasta cuándo se reciben ofertas.
                  </p>
                  <ul className="mt-2 space-y-1">
                    {plan.fichas_sugeridas.map(id => {
                      const r = plan.renglones.find(x => x.fila?.notice_uid === id)
                      return (
                        <li key={id} className="text-xs text-gray-600">
                          {r?.fila?.referencia_sin_fase ?? id}
                          {r?.fila?.cuantia_cop != null
                            && ` · ${fmt(r.fila.cuantia_cop)} COP`}
                          {r?.fila?.url_ficha != null && (
                            <a href={r.fila.url_ficha} target="_blank" rel="noopener noreferrer"
                              className="ml-2 text-brand-700 hover:underline">
                              ficha en SECOP ↗
                            </a>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-gray-900">
                    {fmt(leidas)} {leidas === 1 ? 'ficha leída' : 'fichas leídas'}
                  </p>
                  <ul className="mt-2 divide-y">
                    {Object.entries(fichas).map(([id, f]) => (
                      <FichaEnPantalla key={id} ficha={f}
                        renglon={plan.renglones.find(x => x.fila?.notice_uid === id) ?? null} />
                    ))}
                  </ul>
                </>
              )}
              {/* Las ABRE la extensión, no la persona: es lo que hace que las
                  pausas y el tope se respeten de verdad. */}
              {leidas === 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={pedirFichas}
                    disabled={pidiendoFichas}
                    className="px-3 py-1.5 rounded-md border border-brand-600
                      text-brand-700 text-sm font-medium hover:bg-brand-50
                      disabled:opacity-40"
                  >
                    {pidiendoFichas
                      ? 'Leyendo las fichas…'
                      : `Leer ${fmt(plan.fichas_sugeridas.length)} fichas`}
                  </button>
                  <span className="text-xs text-gray-500">
                    {pidiendoFichas
                      ? 'La extensión las abre de a una, con 5 segundos de pausa. '
                        + 'No cierre esta pantalla: la respuesta llega una sola vez.'
                      : 'Las abre la extensión, con pausas y tope de 8 por turno.'}
                  </span>
                </div>
              )}
              {fichasMotivo !== null && (
                <p className="mt-2 text-xs text-amber-800">{fichasMotivo}</p>
              )}
            </div>
          )}

          {escrito !== null && (
            <div className="bg-brand-50 border border-brand-200 rounded-lg p-4">
              <p className="text-sm text-brand-800">
                Turno confirmado: se crearon <strong>{fmt(escrito.creados)}</strong>{' '}
                {escrito.creados === 1 ? 'proceso' : 'procesos'}
                {escrito.actualizados > 0
                  && ` y se corrió el plazo de ${fmt(escrito.actualizados)}`}.
              </p>
            </div>
          )}

          {cerrado && (
            <p className="bg-brand-50 border border-brand-200 rounded-lg p-4 text-sm text-brand-800">
              Turno cerrado.
            </p>
          )}

          {/* ── MODO PRUEBA ────────────────────────────────────────────────
              Ver `EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO`: mientras esté apagada, un
              proceso creado acá podría volver a nacer en la corrida del radar. */}
          {!EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
              <p className="text-sm font-medium text-amber-900">
                Modo prueba: nada se guarda
              </p>
              <p className="text-sm text-amber-800 mt-1">
                El turno se puede revisar completo, pero no se crea ningún proceso ni
                se marca ninguno como publicado, y el próximo turno vuelve a leer desde
                la misma fecha. «Confirmar» se habilita cuando termine la prueba.
              </p>
            </div>
          )}

          {escrito === null && !cerrado && (
            <div className="flex items-center gap-3">
              {EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO && porNacer === 0 && dudasElegidas === 0
                && plazos === 0 ? (
                <>
                  <button
                    type="button"
                    onClick={cerrarTurno}
                    className="px-4 py-2 rounded-md bg-brand-600 text-white text-sm
                      font-medium hover:bg-brand-700"
                  >
                    Cerrar el turno
                  </button>
                  <span className="text-xs text-gray-500">No hay nada nuevo que crear.</span>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void confirmar()}
                    disabled={guardando || !EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO}
                    className="px-4 py-2 rounded-md bg-brand-600 text-white text-sm
                      font-medium hover:bg-brand-700 disabled:opacity-40"
                  >
                    {guardando
                      ? 'Guardando…'
                      : `Confirmar y crear ${fmt(porNacer + dudasElegidas)}`}
                  </button>
                  <span className="text-xs text-gray-500">
                    {porNacer} del filtro
                    {dudasElegidas > 0 && ` + ${dudasElegidas} admitidos con duda`}
                    {plazos > 0 && ` · ${plazos} ${plazos === 1 ? 'plazo se actualiza' : 'plazos se actualizan'}`}
                  </span>
                </>
              )}
            </div>
          )}

          <Tabla
            titulo="Nuevos"
            renglones={plan.renglones.map((r, i) => ({ r, i }))
              .filter(({ r }) => r.destino === 'nace')}
          />
          <Tabla
            titulo="Por verificar"
            ayuda="El filtro no supo decidirlos. Marque los que quiera crear igual:
              quedan con la duda registrada."
            renglones={plan.renglones.map((r, i) => ({ r, i }))
              .filter(({ r }) => r.destino === 'por_verificar')}
            admitibles={escrito === null && !cerrado}
            admitidos={dudasAdmitidas}
            alAdmitir={alternarDuda}
          />
          <Tabla
            titulo="Ya estaban"
            renglones={plan.renglones.map((r, i) => ({ r, i }))
              .filter(({ r }) => r.destino === 'ya_estaba')}
          />
          <Tabla
            titulo="Excluidos"
            ayuda="Sin plazo abierto, ya adjudicados, o fuera por objeto, zona o piso. Se muestran
              con su motivo para poder auditar el filtro, no para actuar sobre ellos."
            renglones={plan.renglones.map((r, i) => ({ r, i }))
              .filter(({ r }) => r.destino === 'excluido')}
          />
          {/* EL RASTRO TODAVÍA NO SE GUARDA. Mientras la regla de la colección
              de turnos no esté desplegada, estos motivos viven solo en esta
              pantalla y se pierden al cerrarla. Decirlo es más honesto que
              dejar creer que quedó registrado: quien cierre esta pantalla
              sabiendo esto puede anotar aparte lo que le llamó la atención. */}
          <p className="mt-2 text-xs text-gray-500">
            Estos motivos se ven solo acá: el rastro de lo excluido todavía no se
            guarda. Si alguno le llama la atención, anótelo antes de cerrar.
          </p>

          <Tabla
            titulo="Ilegibles"
            ayuda="Filas que llegaron rotas. Se cuentan para que no desaparezcan sin dejar número."
            renglones={plan.renglones.map((r, i) => ({ r, i }))
              .filter(({ r }) => r.destino === 'malformada')}
          />
        </>
      )}
    </div>
  )
}

function Tabla({ titulo, ayuda, renglones, admitibles, admitidos, alAdmitir }: {
  titulo: string
  ayuda?: string
  renglones: { r: Renglon, i: number }[]
  admitibles?: boolean
  admitidos?: Set<number>
  alAdmitir?: (i: number) => void
}) {
  if (renglones.length === 0) return null
  return (
    <section className="bg-white border rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b bg-gray-50">
        <h2 className="text-sm font-semibold text-gray-900">
          {titulo} <span className="text-gray-500 font-normal">({renglones.length})</span>
        </h2>
        {ayuda && <p className="text-xs text-gray-500 mt-0.5">{ayuda}</p>}
      </div>
      <ul className="divide-y">
        {renglones.map(({ r, i }) => (
          <li key={i} className="px-4 py-3 text-sm">
            <div className="flex items-start gap-3">
              {admitibles && alAdmitir && r.fila?.notice_uid != null && (
                <input
                  type="checkbox"
                  className="mt-1 shrink-0"
                  checked={admitidos?.has(i) ?? false}
                  onChange={() => alAdmitir(i)}
                  aria-label={`Crear igual ${r.fila.referencia_sin_fase}`}
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium text-gray-900 truncate">
                  {r.fila?.entidad || '(sin entidad)'}
                  {r.fila?.referencia_sin_fase
                    && <span className="text-gray-500 font-normal"> · {r.fila.referencia_sin_fase}</span>}
                </p>
                {/* Texto de una página externa: se pinta como TEXTO. React lo
                    escapa, y acá no se construye marcado a partir de él. */}
                <p className="text-gray-700 mt-0.5">{r.fila?.objeto || '(sin objeto)'}</p>
                <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                  {r.es_interventoria && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                      Interventoría · revisa la experiencia exigida
                    </span>
                  )}
                  {r.familia !== null && r.destino !== 'nace' && (
                    <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-700">
                      {r.familia}
                    </span>
                  )}
                  {r.fila?.cuantia_cop != null && (
                    <span className="text-gray-500">${fmt(r.fila.cuantia_cop)}</span>
                  )}
                  {r.fila?.palabra_origen && (
                    <span className="text-gray-400">halló: {r.fila.palabra_origen}</span>
                  )}
                  {r.campos_descartados.length > 0 && (
                    <span className="text-amber-700">
                      campos descartados: {r.campos_descartados.join(', ')}
                    </span>
                  )}
                </div>
                {r.motivo !== null && (
                  <p className="text-xs text-gray-600 mt-1">{r.motivo}</p>
                )}
                {r.ya_estaba_en !== null && (
                  <Link
                    to={`/licitaciones/${r.ya_estaba_en}`}
                    className="text-xs text-brand-700 hover:underline"
                  >
                    ver el que ya estaba ↗
                  </Link>
                )}
                {r.fila?.url_ficha != null && (
                  <a
                    href={r.fila.url_ficha}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-brand-700 hover:underline ml-3"
                  >
                    ficha en SECOP ↗
                  </a>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Lo que dijo una ficha. «No dice» es un dato: se muestra como tal. */
function FichaEnPantalla({ ficha: f, renglon }: {
  ficha: FichaLeida, renglon: Renglon | null
}) {
  const siNo = (v: boolean | null | undefined) => (v == null ? 'no dice' : v ? 'sí' : 'no')
  const cuando = (iso: string | null | undefined) =>
    (iso ? fechaEnPalabras(diaEnBogota(iso) ?? iso.slice(0, 10)) : 'no dice')
  const datos: [string, string][] = [
    ['Precio estimado', f.precio_estimado_cop != null
      ? `${fmt(f.precio_estimado_cop)} COP` : 'no dice'],
    ['Dirección', f.direccion_ejecucion || 'no dice'],
    ['Tipo de proceso', f.tipo_proceso || 'no dice'],
    ['Adjudicado', siNo(f.adjudicado)],
    ['Contrato firmado', siNo(f.contrato_firmado)],
    ['Manifestación de interés', cuando(f.manifestacion_iso)],
    ['Limitado a mipymes', siNo(f.limitado_mipyme)],
    ['Cierre', cuando(f.cierre_iso)],
  ]
  return (
    <li className="py-2">
      <p className="text-xs font-medium text-gray-900">
        {renglon?.fila?.referencia_sin_fase ?? '(fuera de este turno)'}
        {renglon?.fila?.entidad && (
          <span className="text-gray-500 font-normal"> · {renglon.fila.entidad}</span>
        )}
      </p>
      <dl className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 text-xs">
        {datos.map(([k, v]) => (
          <div key={k} className="flex gap-1">
            <dt className="text-gray-500 shrink-0">{k}:</dt>
            <dd className="text-gray-800 min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </li>
  )
}
