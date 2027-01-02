// Recibe el turno de la extensión en CUALQUIER pantalla del panel y lo guarda
// solo. No pinta nada: quien oprimió el botón ve el resultado en SECOP.
//
// Solo con el interruptor encendido; apagado, el turno lo muestra la pantalla
// de modo prueba y nada se guarda. Con la sesión vencida no hay oyente y la
// extensión conserva el turno hasta que alguien entre.
//
// El mensaje es dato, nunca instrucción: solo se acepta de esta ventana y de
// este origen, y lo valida `planearLote`.
import { useEffect } from 'react'
import { db } from '../../../firebase/config'
import { useAuth } from '../../../contexts/AuthContext'
import { veLicitacionesUI } from '../../../types/sigp/permisos'
import {
  EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO, fichasDelMensaje,
} from '../../../utils/sigp/puertaLote'
import {
  guardarEntrega, hastaDondeVioElRadar, type FichasDelTurno,
} from '../../../utils/sigp/entregaSabueso'

/** Ocho fichas con sus pausas tardan unos dos minutos. */
const ESPERA_FICHAS_MS = 4 * 60_000
const ESPERA_RADAR_MS = 5_000

export default function EntregaSabueso() {
  const { user } = useAuth()
  if (!EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO || !user || !veLicitacionesUI(user.rol)) return null
  return <Oyente uid={user.uid} nombre={user.nombre} />
}

function Oyente({ uid, nombre }: { uid: string, nombre: string }) {
  useEffect(() => {
    const enviar = (m: Record<string, unknown>) => window.postMessage(m, window.location.origin)
    const esperandoFichas = new Map<string, (d: Record<string, unknown>) => void>()
    // Por turno y tamaño: lo que se envía a mano se suma al turno pendiente.
    // El valor es el acuse ya mandado, por si hay que repetirlo.
    const vistos = new Map<string, Record<string, unknown> | null>()
    let cola: Promise<void> = Promise.resolve()

    const leerFichas = (turno_id: string, ids: readonly string[]) =>
      new Promise<FichasDelTurno | null>(resolver => {
        const reloj = setTimeout(() => {
          esperandoFichas.delete(turno_id)
          resolver(null)
        }, ESPERA_FICHAS_MS)
        esperandoFichas.set(turno_id, d => {
          clearTimeout(reloj)
          esperandoFichas.delete(turno_id)
          resolver({
            fichas: fichasDelMensaje(d),
            motivo: typeof d.motivo === 'string' ? d.motivo : null,
          })
        })
        enviar({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id, ids })
      })

    const oir = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return
      const d = e.data as Record<string, unknown> | null
      if (d === null || typeof d !== 'object' || typeof d.turno_id !== 'string') return
      const turno_id = d.turno_id
      if (d.type === 'NEG_SABUESO_FICHAS_V1') {
        esperandoFichas.get(turno_id)?.(d)
        return
      }
      if (d.type !== 'NEG_SABUESO_LOTE_V1') return
      const leidos = Array.isArray(d.procesos) ? d.procesos.length : 0
      const clave = `${turno_id}:${leidos}`
      if (vistos.has(clave)) {
        const acuse = vistos.get(clave)
        if (acuse) enviar(acuse)
        return
      }
      vistos.set(clave, null)
      const avisar = (estado: string) =>
        enviar({ type: 'NEG_SABUESO_GUARDADO_V1', turno_id, estado })
      avisar('guardando')
      cola = cola.then(async () => {
        try {
          const r = await guardarEntrega(db, d, { uid, nombre }, leerFichas)
          if (r.ok) {
            const acuse = {
              type: 'NEG_SABUESO_ACUSE_V1', turno_id, leidos, aviso: r.aviso,
            }
            vistos.set(clave, acuse)
            enviar(acuse)
            return
          }
          avisar(r.aviso ?? 'sin_guardar')
        } catch {
          avisar('sin_guardar')
        }
        // Sin acuse la extensión lo vuelve a entregar.
        vistos.delete(clave)
      })
    }

    window.addEventListener('message', oir)
    // Primero hasta dónde vio el radar y después «aquí estoy»: así el turno no
    // se guarda antes de saber qué quedó sin ver. Si no contesta, se sigue.
    let montado = true
    const tope = new Promise<null>(r => setTimeout(() => r(null), ESPERA_RADAR_MS))
    void Promise.race([hastaDondeVioElRadar(db), tope])
      .catch(() => null)
      .then(desde => {
        if (!montado) return
        if (desde) enviar({ type: 'NEG_SABUESO_CONFIG_V1', cubrir_desde_iso: desde })
        enviar({ type: 'NEG_SABUESO_PANEL_LISTO_V1', automatico: true })
      })
    return () => {
      montado = false
      window.removeEventListener('message', oir)
    }
  }, [uid, nombre])

  return null
}
