/**
 * LA CAMPANA DE LA OBLIGACIÓN DE CIERRE — lectura viva de `notificaciones`.
 *
 * ── POR QUÉ ESTE HOOK ES PARTE DEL PUNTO 6, NO UN EXTRA ─────────────────────
 *
 * Reconocimiento del diseño (§7.1), verificado en el código:
 *  · `notificaciones` solo la ESCRIBÍA `pages/ObraRegistros.tsx`, para técnicos
 *    de la app móvil.
 *  · `NotificacionesContext.tsx` **NO lee `notificaciones`**: su badge cuenta
 *    formularios sin revisar y técnicos pendientes, y solo se suscribe para
 *    los roles `sst` y `admin`.
 *  · `gerencia_general` y `gerencia_administrativa` **no tenían ninguna
 *    superficie donde ver una notificación.**
 *
 * Conclusión: escribir el aviso sin construir la bandeja produce un aviso
 * perfectamente auditable que nadie va a ver. **La obligación no está hecha
 * sin la campana.**
 *
 * ── LA CONSULTA: UNA SOLA IGUALDAD, SIN ÍNDICE COMPUESTO ────────────────────
 *
 * `where('user_id', '==', uid)` y nada más. El filtro de no-leídos y el orden
 * por fecha se hacen EN CLIENTE a propósito: la regla de la casa es evitar
 * índices compuestos, y una igualdad más un `orderBy` sobre otro campo ya
 * pediría uno.
 *
 * No es una invención: es EXACTAMENTE el patrón que la app Flutter usa en
 * producción para la misma colección (`notificaciones_provider.dart`:
 * `.where('user_id', isEqualTo: uid).snapshots()` y ordena en memoria).
 *
 * ── MARCAR LEÍDO NO APAGA LA OBLIGACIÓN ─────────────────────────────────────
 *
 * `leido: true` sirve para MEDIR lectura (§7.3), no para cerrar el plazo. Si el
 * proceso sigue vigilado y quedan ≤1 días hábiles, mañana vuelve a sonar: el
 * aviso se apaga solo con un movimiento con nombre (presentar, o descartar con
 * motivo y autor). `leido_en` es campo NUEVO: sin el CUÁNDO no hay métrica de
 * latencia.
 *
 * La regla actual de `notificaciones` ya permite al dueño actualizar su
 * documento (`resource.data.get('user_id','') == request.auth.uid`), así que
 * **esto no necesita ningún cambio de reglas.**
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  collection, onSnapshot, query, where, doc, updateDoc, Timestamp,
} from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../contexts/AuthContext'
import {
  NIVELES_AVISO, ROLES_DESTINATARIOS, TIPO_AVISO_CIERRE,
} from '../../utils/sigp/obligacionCierre'
import type { NivelAviso } from '../../utils/sigp/obligacionCierre'
import { TIPO_AVISO_RESUMEN } from '../../utils/sigp/resumenDiario'
import type { ItemResumen } from '../../utils/sigp/resumenDiario'
import { ROLES_VE_LICITACIONES } from '../../types/sigp/permisos'
import type { Rol } from '../../types/sigp/roles'

/** Cuántos días se sigue mostrando un aviso ya leído. */
export const DIAS_LEIDOS_VISIBLES = 7

/** ¿Se muestra? Lo sin leer siempre; lo leído, mientras sea reciente. */
const vigenteEnCampana = (a: AvisoEnCampana, ahora: number): boolean =>
  !a.leido || a.fecha_iso === null
    || ahora - Date.parse(a.fecha_iso) <= DIAS_LEIDOS_VISIBLES * 86_400_000

/** Un aviso, tal como la campana lo necesita. */
export interface AvisoEnCampana {
  id: string
  tipo: string
  titulo: string
  mensaje: string
  leido: boolean
  /** ISO del momento del envío, o `null` si el documento no lo trae. */
  fecha_iso: string | null
  /** ISO de la primera apertura, o `null` si no se ha abierto. */
  leido_en_iso: string | null
  /** Ruta del panel a la que lleva el clic, o `null` si el aviso no la trae. */
  ruta: string | null
  licitacion_id: string | null
  nivel: NivelAviso | null
  dias_habiles_utiles: number | null
  /** `true` si es un aviso de la obligación de cierre. */
  es_cierre: boolean
  /** La lista del resumen diario; vacía en los demás avisos. */
  items: ItemResumen[]
}

const aIso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  const ts = v as { toDate?: () => Date }
  if (typeof ts.toDate === 'function') {
    const d = ts.toDate()
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  return typeof v === 'string' ? v : null
}

const texto = (v: unknown): string => (typeof v === 'string' ? v : '')

function normalizarAviso(id: string, raw: Record<string, unknown>): AvisoEnCampana {
  const tipo = texto(raw.tipo)
  return {
    id,
    tipo,
    titulo: texto(raw.titulo),
    mensaje: texto(raw.mensaje),
    leido: raw.leido === true,
    fecha_iso: aIso(raw.fecha),
    leido_en_iso: aIso(raw.leido_en),
    ruta: typeof raw.ruta === 'string' && raw.ruta.startsWith('/') ? raw.ruta : null,
    licitacion_id: typeof raw.licitacion_id === 'string' ? raw.licitacion_id : null,
    nivel: NIVELES_AVISO.includes(raw.nivel as NivelAviso)
      ? (raw.nivel as NivelAviso) : null,
    dias_habiles_utiles: typeof raw.dias_habiles_utiles === 'number'
      ? raw.dias_habiles_utiles : null,
    es_cierre: tipo === TIPO_AVISO_CIERRE,
    items: tipo === TIPO_AVISO_RESUMEN && Array.isArray(raw.items)
      ? (raw.items as ItemResumen[]).filter((i) =>
        typeof i?.ruta === 'string' && i.ruta.startsWith('/'))
      : [],
  }
}

/**
 * ¿Este rol puede RECIBIR avisos? Los destinatarios de los plazos, y cualquiera
 * que vea licitaciones: a todos ellos se les puede asignar un proceso.
 */
export const veCampanaAvisos = (rol: string | undefined): boolean =>
  ROLES_DESTINATARIOS.includes((rol ?? '') as Rol)
    || ROLES_VE_LICITACIONES.includes((rol ?? '') as Rol)

export interface UsoAvisosCierre {
  avisos: AvisoEnCampana[]
  /** Los no leídos — lo que cuenta el badge. */
  sinLeer: number
  /** `true` mientras no ha llegado la primera respuesta del listener. */
  cargando: boolean
  /** `true` si la suscripción falló (p. ej. reglas): no se finge un cero. */
  error: boolean
  marcarLeido: (id: string) => Promise<void>
  marcarTodosLeidos: () => Promise<void>
}

/**
 * Los avisos del usuario en sesión, en vivo.
 *
 * Solo se suscribe si el rol puede recibir avisos: para un `sst` o un
 * `tecnico` el hook no abre listener ni toca la colección.
 */
export function useAvisosCierre(): UsoAvisosCierre {
  const { user } = useAuth()
  const [avisos, setAvisos] = useState<AvisoEnCampana[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(false)

  const habilitado = Boolean(user?.uid) && veCampanaAvisos(user?.rol)

  useEffect(() => {
    if (!habilitado || !user?.uid) {
      setAvisos([])
      setCargando(false)
      return
    }
    setCargando(true)
    setError(false)
    const unsub = onSnapshot(
      query(collection(db, 'notificaciones'), where('user_id', '==', user.uid)),
      (snap) => {
        const docs = snap.docs
          .map((d) => normalizarAviso(d.id, d.data() as Record<string, unknown>))
          .filter((a) => vigenteEnCampana(a, Date.now()))
          // Más reciente primero; los sin fecha al final (no se inventa un orden).
          .sort((a, b) => (b.fecha_iso ?? '').localeCompare(a.fecha_iso ?? ''))
        setAvisos(docs)
        setCargando(false)
      },
      () => {
        // Un fallo de lectura NO se muestra como «no tienes avisos»: eso sería
        // exactamente el silencio que este punto existe para eliminar.
        setError(true)
        setCargando(false)
      },
    )
    return unsub
  }, [habilitado, user?.uid])

  const sinLeer = useMemo(() => avisos.filter((a) => !a.leido).length, [avisos])

  /**
   * Marca leído CON la hora. Si ya estaba leído no reescribe `leido_en`: la
   * métrica es la PRIMERA apertura, y sobrescribirla la falsearía hacia
   * «siempre se abre rápido».
   */
  const marcarLeido = useCallback(async (id: string) => {
    const aviso = avisos.find((a) => a.id === id)
    if (!aviso || aviso.leido) return
    // `leido_en` solo se escribe si NO estaba: no se toca el valor existente
    // ni se le cambia el tipo por el camino.
    const patch: Record<string, unknown> = { leido: true }
    if (aviso.leido_en_iso === null) patch.leido_en = Timestamp.now()
    await updateDoc(doc(db, 'notificaciones', id), patch)
  }, [avisos])

  const marcarTodosLeidos = useCallback(async () => {
    await Promise.all(avisos.filter((a) => !a.leido).map((a) => marcarLeido(a.id)))
  }, [avisos, marcarLeido])

  return { avisos, sinLeer, cargando, error, marcarLeido, marcarTodosLeidos }
}
