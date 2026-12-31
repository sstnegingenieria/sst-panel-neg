/**
 * El contador del menú, en vivo. Solo se suscribe para quien ve el módulo: lee
 * los procesos en estado «detectada», que es de donde sale el Radar.
 */
import { useEffect, useState } from 'react'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { sinRevisar } from '../../utils/sigp/sinRevisar'
import type { SinRevisar } from '../../utils/sigp/sinRevisar'
import { isoEnBogota } from '../../utils/sigp/calendarioColombia'
import type { Licitacion } from '../../types/sigp/licitacion'

export function useSinRevisarLicitaciones(activo: boolean): SinRevisar | null {
  const [estado, setEstado] = useState<SinRevisar | null>(null)

  useEffect(() => {
    if (!activo) { setEstado(null); return }
    return onSnapshot(
      query(collection(db, 'licitaciones'), where('estado', '==', 'detectada')),
      (snap) => setEstado(sinRevisar(
        snap.docs.map((d) => d.data() as Licitacion), isoEnBogota(new Date()))),
      // Un fallo de lectura no se pinta como «cero sin revisar».
      () => setEstado(null),
    )
  }, [activo])

  return estado
}
