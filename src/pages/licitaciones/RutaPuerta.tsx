// La misma dirección según el interruptor: apagado, la pantalla de revisión en
// modo prueba; encendido, el registro de turnos, solo para gerencia.
import { Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { veRegistroBuscadorUI } from '../../types/sigp/permisos'
import { EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO } from '../../utils/sigp/puertaLote'
import PuertaBuscador from './PuertaBuscador'
import RegistroBuscador from './RegistroBuscador'

export default function RutaPuerta() {
  const { user } = useAuth()
  if (!EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO) return <PuertaBuscador />
  return veRegistroBuscadorUI(user?.rol)
    ? <RegistroBuscador />
    : <Navigate to="/licitaciones" replace />
}
