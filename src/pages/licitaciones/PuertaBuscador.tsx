// LA PUERTA DE ENTRADA EN MODO PRUEBA — muestra un turno de lectura del
// buscador público sin guardar nada, para revisar el filtro.
//
// Con el interruptor encendido esta pantalla no se usa: el turno se guarda solo
// (`entregaSabueso.ts`). Lo que decide vive en `puertaLote.ts`, puro y probado:
// acá no se vuelve a decidir nada, para que no haya dos criterios.
//
// ── EL MENSAJE ES DATO, NUNCA INSTRUCCIÓN ──────────────────────────────────
// Se acepta un mensaje solo si viene de ESTA ventana y de ESTE origen, y solo
// si el `type` es el del contrato. Aun así, su contenido es dato: ningún campo
// del lote decide qué hace esta pantalla, ni se pinta como HTML. Los textos
// del buscador se renderizan como texto de React —que escapa— y nada acá
// construye marcado a partir de ellos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLicitaciones } from '../../hooks/sigp/useLicitaciones'
import {
  planearLote, indicePorNoticeUid, fichasDelMensaje, confirmadosPorElLote,
  fechasPorActualizar,
  type PlanLote, type Renglon, type DocExistente, type FichasLeidas, type FichaLeida,
} from '../../utils/sigp/puertaLote'
import { fraseDeCorte, huecosDelLote } from '../../utils/sigp/avisosDelTurno'
import { diaEnBogota } from '../../utils/sigp/calendarioColombia'
import { fechaEnPalabras } from '../../utils/sigp/bandejaLicitaciones'

/** Los únicos `type` que esta pantalla reconoce. Nada más se mira. */
const TIPO_LOTE = 'NEG_SABUESO_LOTE_V1'
const TIPO_LISTO = 'NEG_SABUESO_PANEL_LISTO_V1'
/** Las fichas: el panel pide (la extensión las abre, con pausas y tope). */
const TIPO_PEDIR_FICHAS = 'NEG_SABUESO_PEDIR_FICHAS_V1'
const TIPO_FICHAS = 'NEG_SABUESO_FICHAS_V1'


const fmt = (n: number) => n.toLocaleString('es-CO')

export default function PuertaBuscador() {
  const { licitaciones, cargada } = useLicitaciones(true)
  const [plan, setPlan] = useState<PlanLote | null>(null)
  const [dudasAdmitidas, setDudasAdmitidas] = useState<Set<number>>(new Set())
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
    window.postMessage({ type: TIPO_LISTO, automatico: false }, window.location.origin)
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

          {encontrados.length > 0 && (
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

          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
            <p className="text-sm font-medium text-amber-900">
              Modo prueba: nada se guarda
            </p>
            <p className="text-sm text-amber-800 mt-1">
              El turno se puede revisar completo, pero no se crea ningún proceso ni se marca
              ninguno como publicado, y el próximo turno vuelve a leer desde la misma fecha.
              Cuando termine la prueba, lo que encuentre el buscador entrará solo al Radar.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled
              className="px-4 py-2 rounded-md bg-brand-600 text-white text-sm
                font-medium disabled:opacity-40"
            >
              Confirmar y crear {fmt(porNacer + dudasElegidas)}
            </button>
            <span className="text-xs text-gray-500">
              {porNacer} del filtro
              {dudasElegidas > 0 && ` + ${dudasElegidas} admitidos con duda`}
              {plazos > 0 && ` · ${plazos} ${plazos === 1 ? 'plazo se actualiza' : 'plazos se actualizan'}`}
            </span>
          </div>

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
            admitibles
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
