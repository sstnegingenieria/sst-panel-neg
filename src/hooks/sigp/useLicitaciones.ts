/**
 * Datos del módulo Licitaciones (1.4).
 *
 * Lectura PUNTUAL con `getDocs` (patrón `useFirestore` de la casa), no
 * onSnapshot: la bandeja no necesita tiempo real y una licitación la mueve
 * una sola persona. La ÚNICA excepción es `useSaludRadar`, abajo: el aviso de
 * «la corrida no terminó» tiene que aparecer y apagarse solo, y un aviso que
 * exige recargar para verse es otra vez un aviso que nadie ve.
 *
 * Consulta SIN índice compuesto: se trae la colección y se reparte
 * client-side con los helpers puros de `utils/sigp/bandejaLicitaciones.ts`.
 * El volumen lo permite (≈370 históricos + lo que entre por año) y evita
 * pedirle a alguien que cree índices para una bandeja.
 */
import { useCallback, useEffect, useState } from 'react'
import { collection, doc, getDoc, getDocs, onSnapshot } from 'firebase/firestore'
import { db } from '../../firebase/config'
import type { LicitacionConId } from '../../utils/sigp/bandejaLicitaciones'
import {
  CAPACIDAD_SEMANAL_DEFAULT, FECHA_ENTREGA_DEFAULT, fechaEntregaValida,
} from '../../utils/sigp/bandejaLicitaciones'
import { HORAS_UTILES_DIA_DEFAULT, horasUtilesValidas } from '../../utils/sigp/ventanaLicitacion'
import type { RegistroSemaforoVersiones } from '../../types/sigp/semaforoVersiones'
import { leerSaludRadar } from '../../utils/sigp/saludRadar'
import type { SaludRadar } from '../../utils/sigp/saludRadar'

export function useLicitaciones(habilitado: boolean) {
  const [licitaciones, setLicitaciones] = useState<LicitacionConId[]>([])
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // `true` desde que la primera lectura terminó: antes, una lista vacía no dice nada.
  const [cargada, setCargada] = useState(false)

  const recargar = useCallback(async () => {
    if (!habilitado) return
    setCargando(true)
    setError(null)
    try {
      const snap = await getDocs(collection(db, 'licitaciones'))
      setLicitaciones(snap.docs.map(d => ({ id: d.id, ...d.data() }) as LicitacionConId))
    } catch {
      setError('No se pudieron cargar las licitaciones')
      setLicitaciones([])
    } finally {
      setCargando(false)
      setCargada(true)
    }
  }, [habilitado])

  useEffect(() => { void recargar() }, [recargar])

  return { licitaciones, cargando, cargada, error, recargar }
}

/**
 * Los dos parámetros que el área ajusta SIN desplegar, en
 * `configuracion/licitaciones`:
 *
 *  · `capacidad_semanal` — cuántas licitaciones caben en una semana.
 *  · `horas_utiles_dia`  — horas que se dedican a UNA licitación en un día
 *    hábil; alimenta el reloj de ventana.
 *  · `fecha_entrega`     — desde cuándo cuenta la vista «Se vencieron». Ver el comentario de
 *    `HORAS_UTILES_DIA_DEFAULT`: es un supuesto no medido y tampoco conoce
 *    los festivos colombianos (sesgo permisivo declarado).
 *
 * Si el documento no existe todavía, los defaults valen — el módulo funciona
 * antes de que nadie configure nada. Un valor basura (texto, cero, negativo)
 * también cae al default: la configuración puede estar mal escrita y el
 * módulo no puede quedarse sin reloj por eso.
 */
export function useConfigLicitaciones(habilitado: boolean) {
  const [capacidad, setCapacidad] = useState(CAPACIDAD_SEMANAL_DEFAULT)
  const [horasUtilesDia, setHorasUtilesDia] = useState(HORAS_UTILES_DIA_DEFAULT)
  const [cargada, setCargada] = useState(false)
  const [fechaEntrega, setFechaEntrega] = useState(FECHA_ENTREGA_DEFAULT)

  const recargar = useCallback(async () => {
    if (!habilitado) return
    try {
      const s = await getDoc(doc(db, 'configuracion', 'licitaciones'))
      const d = s.exists()
        ? (s.data() as {
            capacidad_semanal?: unknown; horas_utiles_dia?: unknown; fecha_entrega?: unknown
          })
        : {}
      setFechaEntrega(fechaEntregaValida(d.fecha_entrega))
      const cap = d.capacidad_semanal
      setCapacidad(typeof cap === 'number' && cap > 0 ? Math.floor(cap) : CAPACIDAD_SEMANAL_DEFAULT)
      setHorasUtilesDia(horasUtilesValidas(d.horas_utiles_dia))
    } catch {
      setCapacidad(CAPACIDAD_SEMANAL_DEFAULT)
      setHorasUtilesDia(HORAS_UTILES_DIA_DEFAULT)
      setFechaEntrega(FECHA_ENTREGA_DEFAULT)
    } finally {
      setCargada(true)
    }
  }, [habilitado])

  useEffect(() => { void recargar() }, [recargar])

  return { capacidad, horasUtilesDia, fechaEntrega, cargada, recargar }
}

/**
 * Registro del criterio (`configuracion/semaforo_versiones`), para poder
 * mostrar el texto de `limitaciones` EN VIVO.
 *
 * ⚠ Se lee de Firestore a propósito, no de la constante TS: cuando la
 * dirección corrija el texto —o adopte una v1.1— el usuario tiene que ver lo
 * que dice el registro HOY, no lo que decía el bundle del último deploy. La
 * constante existe para la semilla y los tests; la UI lee el dato.
 */
export function useCriterioSemaforo(habilitado: boolean, version: string | null) {
  const [limitaciones, setLimitaciones] = useState<string | null>(null)
  const [definicion, setDefinicion] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)

  useEffect(() => {
    if (!habilitado || !version) return
    let vivo = true
    setCargando(true)
    getDoc(doc(db, 'configuracion', 'semaforo_versiones'))
      .then(s => {
        if (!vivo) return
        const reg = s.exists() ? (s.data() as RegistroSemaforoVersiones) : null
        // ⚠ La clave lleva punto ('v1.0'): se accede por índice del objeto,
        // JAMÁS por ruta de campo de Firestore (ver el gotcha documentado en
        // types/sigp/semaforoVersiones.ts).
        const v = reg?.versiones?.[version] ?? null
        // Los dos campos de v1.1 son para quien DECIDE; `definicion` y
        // `limitaciones` son para quien audita. Si el registro todavía no los
        // trae —una versión anterior a v1.1— se cae a los viejos: es mejor un
        // texto técnico que un hueco.
        setLimitaciones(v?.antes_de_descartar ?? v?.limitaciones ?? null)
        setDefinicion(v?.resumen ?? v?.definicion ?? null)
      })
      .catch(() => { if (vivo) { setLimitaciones(null); setDefinicion(null) } })
      .finally(() => { if (vivo) setCargando(false) })
    return () => { vivo = false }
  }, [habilitado, version])

  return { limitaciones, definicion, cargando }
}

/**
 * EL AGREGADO DE LA CUARTA EXCLUSIÓN, para el contador de «llegaron tarde»
 * (11, 7-dic-2026).
 *
 * Desde el 7-dic-2026 el radar NO crea documentos para los procesos que
 * detecta con el cierre ya pasado. Esos ya no llegan a la cola — y si el
 * panel solo contara documentos, la cifra bajaría a cero y parecería que el
 * radar mejoró, cuando lo que cambió fue que dejó de crearlos.
 *
 * Así que la sección muestra DOS números, y nunca uno solo:
 *  · los documentos que siguen en la cola (los creados antes de la regla), y
 *  · cuántos dejó de crear la ÚLTIMA corrida, que es este agregado.
 *
 * Se lee de `configuracion/radar_secop`, que ya es legible para el módulo
 * (el `match /configuracion/{docId}` de las reglas, con `accesoSIGP`): no
 * hace falta ninguna regla nueva.
 *
 * La FORMA se escribe acá y no se importa de `radarCorrida.ts` a propósito:
 * nadie en `src/` importa ese módulo, y el bundle del panel no lo carga (fila 7
 * de `docs/bitacora-despliegues-web.md`). Lo que el panel lee es un documento
 * de Firestore, no el tipo del escritor.
 *
 * `null` cuando el documento no existe, cuando la última corrida es anterior
 * a la regla (no trae el campo) o cuando la lectura falla. La sección
 * entonces no muestra la línea: mejor un hueco que un cero inventado.
 */
export function useSaludRadar(habilitado: boolean): SaludRadar | null {
  const [salud, setSalud] = useState<SaludRadar | null>(null)

  useEffect(() => {
    if (!habilitado) return
    let vivo = true
    // En TIEMPO REAL, a diferencia del resto de lo que esta página lee del
    // documento: el aviso tiene que aparecer y DESAPARECER solo. Si para verlo
    // hay que recargar, es otra vez un aviso que nadie ve. Es un documento y
    // dos corridas al día.
    const corta = onSnapshot(
      doc(db, 'configuracion', 'radar_secop'),
      s => { if (vivo) setSalud(leerSaludRadar(s.exists() ? s.data() : null)) },
      () => { if (vivo) setSalud(null) },
    )
    return () => { vivo = false; corta() }
  }, [habilitado])

  return salud
}

export function useRadarNacieronVencidas(habilitado: boolean) {
  const [vencidas, setVencidas] = useState<
    { procesos: number; valor_total: number; dia_corrida: string } | null>(null)

  useEffect(() => {
    if (!habilitado) return
    let vivo = true
    getDoc(doc(db, 'configuracion', 'radar_secop'))
      .then(s => {
        if (!vivo) return
        const d = s.exists() ? (s.data() as Record<string, unknown>) : null
        const ult = (d?.ultima_corrida ?? null) as Record<string, unknown> | null
        const nv = (ult?.nacieron_vencidas ?? null) as Record<string, unknown> | null
        // Se exige la forma completa: un agregado a medias no se muestra.
        setVencidas(
          nv && typeof nv.procesos === 'number' && typeof nv.valor_total === 'number'
            && typeof nv.dia_corrida === 'string'
            ? { procesos: nv.procesos, valor_total: nv.valor_total, dia_corrida: nv.dia_corrida }
            : null,
        )
      })
      .catch(() => { if (vivo) setVencidas(null) })
    return () => { vivo = false }
  }, [habilitado])

  return vencidas
}
