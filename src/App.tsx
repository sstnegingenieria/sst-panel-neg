import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { NotificacionesProvider } from './contexts/NotificacionesContext'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Obras from './pages/Obras'
import Contratistas from './pages/Contratistas'
import Usuarios from './pages/Usuarios'
import ObrasHub from './pages/ObrasHub'
import ObraRegistros from './pages/ObraRegistros'
import Reportes from './pages/Reportes'
import Indicadores from './pages/Indicadores'
import Layout from './components/Layout'
import { ToastContainer } from './components/shared/Toast'
import { ProtectedRoute } from './components/ProtectedRoute'
import PanelSigp from './pages/sigp/PanelSigp'
import ClientesSigp from './pages/sigp/ClientesSigp'
import ClienteDetalleSigp from './pages/sigp/ClienteDetalleSigp'
import LpuDetalleSigp from './pages/sigp/LpuDetalleSigp'
import SolicitudesSigp from './pages/sigp/SolicitudesSigp'
import SolicitudDetalleSigp from './pages/sigp/SolicitudDetalleSigp'
import VisitasSigp from './pages/sigp/VisitasSigp'
import VisitaDetalleSigp from './pages/sigp/VisitaDetalleSigp'
import CotizacionesSigp from './pages/sigp/CotizacionesSigp'
import CotizacionDetalleSigp from './pages/sigp/CotizacionDetalleSigp'
import ProyectosSigp from './pages/sigp/ProyectosSigp'
import ProyectoDetalleSigp from './pages/sigp/ProyectoDetalleSigp'
import OrdenesCompraSigp from './pages/sigp/OrdenesCompraSigp'
import { ROLES_CON_ACCESO_SIGP, accesoSST, accesoSIGP, accesoResidente, type Rol } from './types/sigp/roles'
import ShellResidente from './components/ShellResidente'
import ActividadesSigp from './pages/sigp/ActividadesSigp'
import Licitaciones from './pages/licitaciones/Licitaciones'
import LicitacionNueva from './pages/licitaciones/LicitacionNueva'
import PuertaBuscador from './pages/licitaciones/PuertaBuscador'
import LicitacionDetalle from './pages/licitaciones/LicitacionDetalle'
import AccionesMejora from './pages/acciones/AccionesMejora'
import AccionMejoraDetalle from './pages/acciones/AccionMejoraDetalle'
import ActasEpp from './pages/epp/ActasEpp'
import ActaEppEditor from './pages/epp/ActaEppEditor'
import ActaEppDetalle from './pages/epp/ActaEppDetalle'
import CatalogoEpp from './pages/epp/CatalogoEpp'
import {
  ROLES_VE_DASHBOARD_SST,
  ROLES_VE_TECNICOS,
  ROLES_VE_REGISTROS,
  ROLES_VE_REPORTES,
  ROLES_VE_OBRAS,
  ROLES_VE_CONTRATISTAS,
  ROLES_VE_FACTURACION,
  ROLES_VE_VERIFICACION_SST,
  ROLES_GESTIONA_COMPRAS,
  ROLES_VEN_OC,
  ROLES_VE_ACTIVIDADES,
  ROLES_VE_PROYECTOS,
  ROLES_VE_HORARIO,
  ROLES_VE_TAREAS,
  ROLES_VE_LICITACIONES,
  ROLES_GESTIONA_ACAP,
  ROLES_GESTIONA_EPP,
  ROLES_VE_INDICADORES_SST,
  ROLES_GESTIONA_EMPLEADOS,
} from './types/sigp/permisos'
import HorarioAsistencia from './pages/administrativa/HorarioAsistencia'
import FacturacionPagos from './pages/administrativa/FacturacionPagos'
import Proveedores from './pages/administrativa/Proveedores'
import EmpleadosDirectos from './pages/administrativa/EmpleadosDirectos'
import VerificacionContratistas from './pages/VerificacionContratistas'
import Tareas from './pages/tareas/Tareas'

function ProtectedRoutes() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-brand-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Cargando...</p>
        </div>
      </div>
    )
  }

  if (!user) return <Login />

  // residente_obra — empleado NEG con acceso RESTRINGIDO al cliente asignado.
  // Rama PROPIA del gatekeeper: monta la MISMA página de Actividades que los
  // internos (una sola UI — las reglas y la preselección de cliente hacen el
  // resto) dentro de un shell mínimo sin sidebar. Cualquier URL cae a la
  // única ruta, sin cadenas de redirect con las rutas internas (anti-bucle,
  // lección Hotfix A).
  if (accesoResidente(user.rol as Rol)) {
    return (
      <Routes>
        <Route path="/sigp/actividades" element={<ShellResidente><ActividadesSigp /></ShellResidente>} />
        <Route path="*" element={<Navigate to="/sigp/actividades" replace />} />
      </Routes>
    )
  }

  if (!accesoSST(user.rol as Rol) && !accesoSIGP(user.rol as Rol)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-100 mb-4">
            <svg className="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h1 className="text-xl font-bold text-gray-800">Acceso no autorizado</h1>
          <p className="text-gray-500 mt-2 text-sm">
            Tu cuenta no tiene permiso para acceder a este panel.
          </p>
          <button
            onClick={() => { import('./firebase/config').then(({ auth }) => auth.signOut()) }}
            className="mt-6 text-sm text-brand-600 hover:underline"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<ProtectedRoute rolesPermitidos={ROLES_VE_DASHBOARD_SST} redirectTo="/sigp/panel"><Dashboard /></ProtectedRoute>} />
        <Route path="/obras" element={<ProtectedRoute rolesPermitidos={ROLES_VE_OBRAS}><Obras /></ProtectedRoute>} />
        <Route path="/contratistas" element={<ProtectedRoute rolesPermitidos={ROLES_VE_CONTRATISTAS}><Contratistas /></ProtectedRoute>} />
        <Route path="/usuarios" element={<ProtectedRoute rolesPermitidos={ROLES_VE_TECNICOS} redirectTo="/sigp/panel"><Usuarios /></ProtectedRoute>} />
        <Route path="/registros" element={<ProtectedRoute rolesPermitidos={ROLES_VE_REGISTROS} redirectTo="/sigp/panel"><ObrasHub /></ProtectedRoute>} />
        <Route path="/registros/:obraId" element={<ProtectedRoute rolesPermitidos={ROLES_VE_REGISTROS} redirectTo="/sigp/panel"><ObraRegistros /></ProtectedRoute>} />
        <Route path="/reportes" element={<ProtectedRoute rolesPermitidos={ROLES_VE_REPORTES} redirectTo="/sigp/panel"><Reportes /></ProtectedRoute>} />
        <Route path="/indicadores" element={<ProtectedRoute rolesPermitidos={ROLES_VE_INDICADORES_SST} redirectTo="/"><Indicadores /></ProtectedRoute>} />
        {/* Bloque 3a — Gate SST previo a la liquidación (vista del área SST) */}
        <Route path="/verificacion-contratistas" element={<ProtectedRoute rolesPermitidos={ROLES_VE_VERIFICACION_SST} redirectTo="/sigp/panel"><VerificacionContratistas /></ProtectedRoute>} />

        {/* Módulo Tareas (SB2, 14-ago-2026): asignación + balón en cancha,
            los 9 roles del panel. La ruta NO se gatea por el flag
            sigp_tareas_enabled (convención: el flag solo oculta el sidebar). */}
        <Route path="/tareas" element={<ProtectedRoute rolesPermitidos={ROLES_VE_TAREAS} redirectTo="/"><Tareas /></ProtectedRoute>} />

        {/* Módulo LICITACIONES (1.4, 21-ago-2026) — grupo propio, fuera del
            SIGP: el frente de Karen es la contratación pública, no la
            operación de proyectos. La ruta NO se gatea por
            sigp_licitaciones_enabled (convención de Tareas y Actividades: el
            flag solo oculta el ítem del sidebar). La protección real son las
            reglas — `gestionaLicitaciones()` en firestore.rules; ROLES_VE_
            LICITACIONES es su espejo de UI.
            redirectTo /sigp/panel: el default `/` haría bucle para comercial
            (lección del Hotfix A). */}
        <Route path="/licitaciones" element={<ProtectedRoute rolesPermitidos={ROLES_VE_LICITACIONES} redirectTo="/sigp/panel"><Licitaciones /></ProtectedRoute>} />
        <Route path="/licitaciones/nueva" element={<ProtectedRoute rolesPermitidos={ROLES_VE_LICITACIONES} redirectTo="/sigp/panel"><LicitacionNueva /></ProtectedRoute>} />
        {/* La puerta de entrada del botón sobre el buscador público. Mismo rol
            que la bandeja: quien puede registrar un proceso a mano puede
            confirmar un turno de lectura — es el mismo acto por otro camino. */}
        <Route path="/licitaciones/puerta" element={<ProtectedRoute rolesPermitidos={ROLES_VE_LICITACIONES} redirectTo="/sigp/panel"><PuertaBuscador /></ProtectedRoute>} />
        <Route path="/licitaciones/:licitacionId" element={<ProtectedRoute rolesPermitidos={ROLES_VE_LICITACIONES} redirectTo="/sigp/panel"><LicitacionDetalle /></ProtectedRoute>} />

        {/* Acciones de mejora / NC (AC/AP, cláusula 10.2 — Fase 1). El flag
            sigp_acciones_enabled solo oculta el ítem del sidebar; la protección real
            son las reglas (gestionaAcAp()), de las que ROLES_GESTIONA_ACAP es espejo.
            redirectTo /sigp/panel: GI y admin tienen accesoSIGP (sin bucle). */}
        <Route path="/acciones-mejora" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_ACAP} redirectTo="/sigp/panel"><AccionesMejora /></ProtectedRoute>} />
        <Route path="/acciones-mejora/:accionId" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_ACAP} redirectTo="/sigp/panel"><AccionMejoraDetalle /></ProtectedRoute>} />

        {/* Actas de entrega de EPP (SST-FT-AEP-18). El flag sigp_epp_enabled solo oculta
            el ítem del sidebar; la protección real son las reglas (gestionaEpp()), de las
            que ROLES_GESTIONA_EPP es espejo. GI y admin tienen accesoSIGP (sin bucle). */}
        <Route path="/actas-epp" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_EPP} redirectTo="/sigp/panel"><ActasEpp /></ProtectedRoute>} />
        <Route path="/actas-epp/nueva" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_EPP} redirectTo="/sigp/panel"><ActaEppEditor /></ProtectedRoute>} />
        <Route path="/actas-epp/catalogo" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_EPP} redirectTo="/sigp/panel"><CatalogoEpp /></ProtectedRoute>} />
        <Route path="/actas-epp/:actaId" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_EPP} redirectTo="/sigp/panel"><ActaEppDetalle /></ProtectedRoute>} />
        <Route path="/actas-epp/:actaId/editar" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_EPP} redirectTo="/sigp/panel"><ActaEppEditor /></ProtectedRoute>} />

        {/* Rutas SIGP (placeholders F0). Protegidas por rol con ProtectedRoute
            ('admin' siempre incluido como fallback). La sección del Sidebar se
            oculta con el flag sigp_f1_enabled (Remote Config); responden por URL directa si el
            rol del usuario lo permite. */}
        <Route path="/sigp/panel" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><PanelSigp /></ProtectedRoute>} />
        {/* Hotfix A: la ruta legacy /sigp/obras sigue viva pero con los MISMOS
            roles de la vista (SST/administrativa) — los gestores van a Proyectos */}
        <Route path="/sigp/obras" element={<ProtectedRoute rolesPermitidos={ROLES_VE_OBRAS}><Obras /></ProtectedRoute>} />
        <Route path="/sigp/clientes" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><ClientesSigp /></ProtectedRoute>} />
        {/* UX jul-2026: la gestión de LPU vive en el detalle del cliente; la
            bandeja vieja redirige con gracia (enlaces guardados). El detalle
            de una LPU específica sigue en su ruta. */}
        <Route path="/sigp/clientes/:clienteId" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><ClienteDetalleSigp /></ProtectedRoute>} />
        <Route path="/sigp/lpus" element={<Navigate to="/sigp/clientes" replace />} />
        <Route path="/sigp/lpus/:lpuId" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><LpuDetalleSigp /></ProtectedRoute>} />
        <Route path="/sigp/solicitudes" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><SolicitudesSigp /></ProtectedRoute>} />
        <Route path="/sigp/solicitudes/:solicitudId" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><SolicitudDetalleSigp /></ProtectedRoute>} />
        <Route path="/sigp/visitas" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><VisitasSigp /></ProtectedRoute>} />
        <Route path="/sigp/visitas/:visitaId" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><VisitaDetalleSigp /></ProtectedRoute>} />
        <Route path="/sigp/cotizaciones" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><CotizacionesSigp /></ProtectedRoute>} />
        <Route path="/sigp/cotizaciones/:cotizacionId" element={<ProtectedRoute rolesPermitidos={ROLES_CON_ACCESO_SIGP}><CotizacionDetalleSigp /></ProtectedRoute>} />
        {/* #2b — Catálogo NEG: vive como pestaña de Cotizaciones (reorg de
            navegación); la ruta vieja redirige — enlaces guardados no se
            rompen (patrón /sigp/lpus del PR #24) */}
        <Route path="/sigp/catalogo" element={<Navigate to="/sigp/cotizaciones?tab=catalogo" replace />} />
        {/* F2.1.a — las páginas además se auto-gatean con sigp_f2_enabled.
            §16 (ii): proyectos es dominio de ejecución — SOLO los 6 roles de
            ROLES_VE_PROYECTOS (sin comercial; espeja puedeVerProyectos() de
            firestore.rules). redirectTo /sigp/panel: el default /registros
            haría bucle para comercial (lección Hotfix A). */}
        <Route path="/sigp/proyectos" element={<ProtectedRoute rolesPermitidos={ROLES_VE_PROYECTOS} redirectTo="/sigp/panel"><ProyectosSigp /></ProtectedRoute>} />
        <Route path="/sigp/proyectos/:proyectoId" element={<ProtectedRoute rolesPermitidos={ROLES_VE_PROYECTOS} redirectTo="/sigp/panel"><ProyectoDetalleSigp /></ProtectedRoute>} />
        {/* Compras · C2 — bandeja de órdenes de compra (acciones en la ficha del proyecto) */}
        <Route path="/sigp/ordenes-compra" element={<ProtectedRoute rolesPermitidos={ROLES_VEN_OC}><OrdenesCompraSigp /></ProtectedRoute>} />
        {/* Actividades F1 (17-ago): la MISMA página que monta la rama del
            residente — acá dentro del Layout para los internos. La ruta no se
            gatea por el flag (convención Tareas: el flag solo oculta sidebar). */}
        <Route path="/sigp/actividades" element={<ProtectedRoute rolesPermitidos={ROLES_VE_ACTIVIDADES}><ActividadesSigp /></ProtectedRoute>} />
        {/* Módulo Gerencia Administrativa (Bloque 1) — fuera del grupo SIGP */}
        <Route path="/administrativa/facturacion" element={<ProtectedRoute rolesPermitidos={ROLES_VE_FACTURACION}><FacturacionPagos /></ProtectedRoute>} />
        {/* Módulo Compras (C1) — proveedores; solo gerencia_administrativa/admin */}
        <Route path="/administrativa/proveedores" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_COMPRAS}><Proveedores /></ProtectedRoute>} />
        {/* Maestro de empleados directos (RRHH) — dato sensible, 3 roles */}
        <Route path="/administrativa/empleados" element={<ProtectedRoute rolesPermitidos={ROLES_GESTIONA_EMPLEADOS} redirectTo="/sigp/panel"><EmpleadosDirectos /></ProtectedRoute>} />
        {/* #3 Horario y asistencia (07-ago) — reportes de reloj + ausentismos;
            todas las gerencias + admin (gerencia_administrativa opera). */}
        <Route path="/administrativa/horario" element={<ProtectedRoute rolesPermitidos={ROLES_VE_HORARIO} redirectTo="/sigp/panel"><HorarioAsistencia /></ProtectedRoute>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}


export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <NotificacionesProvider>
          <ProtectedRoutes />
          <ToastContainer />
        </NotificacionesProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
