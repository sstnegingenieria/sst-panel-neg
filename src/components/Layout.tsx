import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import Header from './Header'
import RecordatorioCierreSesion from './sigp/horario/RecordatorioCierreSesion'
import RecordatorioTareas from './sigp/tareas/RecordatorioTareas'
import EntregaSabueso from './sigp/licitaciones/EntregaSabueso'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { usePresencia } from '../hooks/usePresencia'

export default function Layout() {
  const esEscritorio = useMediaQuery('(min-width: 1024px)')
  // Jornada por PRESENCIA: late mientras el panel está en uso (el hook
  // decide por rol; privacidad por construcción — ver usePresencia.ts).
  usePresencia()
  const [collapsed, setCollapsed] = useState(false)   // rail (escritorio)
  const [mobileOpen, setMobileOpen] = useState(false) // cajón (móvil)

  // La hamburguesa colapsa el rail en escritorio y abre/cierra el cajón en móvil.
  const toggle = () => {
    if (esEscritorio) setCollapsed(c => !c)
    else setMobileOpen(o => !o)
  }

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50 print:block print:h-auto print:overflow-visible">
      <Sidebar
        collapsed={esEscritorio ? collapsed : false}
        mobileOpen={mobileOpen}
        onNavigate={() => setMobileOpen(false)}
      />

      {/* Backdrop del cajón (solo móvil) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      )}

      <div className="flex flex-col flex-1 overflow-hidden min-w-0 print:block print:overflow-visible">
        <Header onToggleSidebar={toggle} sidebarCollapsed={collapsed} />
        <main className="flex-1 overflow-y-auto p-4 lg:p-6 print:overflow-visible print:p-0">
          <Outlet />
        </main>
      </div>

      {/* #3 Horario: recordatorio de cierre de sesión al fin de la jornada
          (todos los roles; una vez por día; el logout registra la salida). */}
      <RecordatorioCierreSesion />
      {/* Módulo Tareas (SB2): recordatorio de tareas/balón pendientes, una
          vez por día — gateado por flag + rol dentro del propio componente. */}
      <RecordatorioTareas />
      {/* El turno del buscador se guarda desde cualquier pantalla. */}
      <EntregaSabueso />
    </div>
  )
}
