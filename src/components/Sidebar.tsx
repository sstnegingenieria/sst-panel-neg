import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useNotificaciones } from '../contexts/NotificacionesContext'
import { usePendientesSigp } from '../hooks/sigp/usePendientesSigp'
import { useSinRevisarLicitaciones } from '../hooks/sigp/useSinRevisarLicitaciones'
import { useTareasPendientes } from '../hooks/sigp/useTareasPendientes'
import { usePendientesVerificacionSst } from '../hooks/usePendientesVerificacionSst'
import { useFeatureFlag } from '../hooks/useFeatureFlag'
import { accesoSIGP, type Rol } from '../types/sigp/roles'
import {
  veDashboardSST,
  veObras,
  veContratistas,
  veTecnicos,
  veRegistros,
  veReportes,
  veProyectosUI,
  veFacturacionUI,
  veHorarioUI,
  veVerificacionSstUI,
  puedeGestionarComprasUI,
  veOcUI,
  veTareasUI,
  veLicitacionesUI,
  veAccionesMejoraUI,
  veEppUI,
  veActividadesUI,
  veIndicadoresSstUI,
  puedeGestionarEmpleadosUI,
} from '../types/sigp/permisos'

interface SidebarProps {
  collapsed: boolean
  /** Cajón abierto (solo aplica en móvil, < lg). */
  mobileOpen?: boolean
  /** Se llama al hacer clic en un ítem (cierra el cajón en móvil). */
  onNavigate?: () => void
}

const navItems = [
  {
    to: '/',
    label: 'Dashboard',
    ve: veDashboardSST,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
    ),
  },
  {
    to: '/obras',
    label: 'Obras',
    ve: veObras,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
      </svg>
    ),
  },
  {
    to: '/contratistas',
    label: 'Contratistas',
    ve: veContratistas,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
  {
    to: '/usuarios',
    label: 'Técnicos',
    ve: veTecnicos,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      </svg>
    ),
  },
  {
    to: '/registros',
    label: 'Registros',
    ve: veRegistros,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
  },
  {
    to: '/reportes',
    label: 'Reportes',
    ve: veReportes,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
    ),
  },
  // Indicadores SG-SST F1 (22-sep-2026): tablero del Plan de Evaluación por
  // Indicadores (SST-PLA-EI-24) — captura manual + semáforo + gráfico.
  {
    to: '/indicadores',
    label: 'Indicadores',
    ve: veIndicadoresSstUI,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M3 3v18h18M7 14l4-4 3 3 5-6" />
      </svg>
    ),
  },
  // Bloque 3a (23-jul-2026): gate SST previo a la liquidación — cola de
  // proyectos facturados/pagados donde SST verifica al contratista.
  {
    to: '/verificacion-contratistas',
    label: 'Verificación SST',
    ve: veVerificacionSstUI,
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
      </svg>
    ),
  },
]

// Ítems de navegación del SIGP. Se muestran TODOS si el flag sigp_f1_enabled
// (Remote Config) está activo y el usuario tiene acceso SIGP (ver accesoSIGP).
// La granularidad fina por vista se maneja dentro de cada página, no en el sidebar.
const sigpNavItems: {
  to: string
  label: string
  icon: JSX.Element
}[] = [
  {
    to: '/sigp/panel',
    label: 'Panel',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
      </svg>
    ),
  },
  // Bloque 6 (22-jul-2026): "Obras" volvió al grupo SST del sidebar — la vista
  // ya es informativa SST (las obras nacen de los proyectos); en SIGP basta
  // "Proyectos". La ruta /sigp/obras sigue viva (enlaces guardados).
  {
    to: '/sigp/clientes',
    label: 'Clientes',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
      </svg>
    ),
  },
  // UX jul-2026: "LPU" salió del sidebar — la gestión vive en el detalle de
  // cada cliente (pestaña "Listas de precios"). /sigp/lpus redirige a Clientes.
  {
    to: '/sigp/solicitudes',
    label: 'Solicitudes',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
      </svg>
    ),
  },
  {
    to: '/sigp/visitas',
    label: 'Visitas',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
  {
    to: '/sigp/cotizaciones',
    label: 'Cotizaciones',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    ),
  },
  // #2b — el Catálogo NEG vive como PESTAÑA de Cotizaciones (reorg de
  // navegación) — sin ítem propio; /sigp/catalogo redirige.
  // F2.1 — visible con sigp_f2_enabled + veProyectosUI (gestión o aprobación)
  // (filtro en el render, no aquí).
  {
    to: '/sigp/proyectos',
    label: 'Proyectos',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
      </svg>
    ),
  },
  // Actividades F1 (17-ago-2026): operación in-house por LPU — visible con
  // sigp_actividades_enabled + veActividadesUI (filtro en el render).
  {
    to: '/sigp/actividades',
    label: 'Actividades',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m8.9-4.414c.376.023.75.05 1.124.08 1.131.094 1.976 1.057 1.976 2.192V16.5A2.25 2.25 0 0118 18.75h-2.25m-7.5-10.5H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V18.75m-7.5-10.5h6.375c.621 0 1.125.504 1.125 1.125v9.375m-8.25-3l1.5 1.5 3-3.75" />
      </svg>
    ),
  },
  // "Órdenes de compra" vivió aquí de C2 (02-ago) al 22-oct-2026: desde el
  // cambio de régimen OC2 (#138/#139) su bandeja es el puesto de trabajo de
  // gerencia_administrativa → se movió al grupo ADMINISTRATIVA, junto a
  // Proveedores. Solo agrupación de menú: la RUTA sigue /sigp/ordenes-compra
  // (los deep-links "Ir a revisar →" de la ficha dependen de ella) y el gate
  // sigue veOcUI.
]

export default function Sidebar({ collapsed, mobileOpen = false, onNavigate }: SidebarProps) {
  const { user } = useAuth()
  const { pendientesRegistros, pendientesTecnicos } = useNotificaciones()
  const navigate = useNavigate()
  const sigpEnabled = useFeatureFlag('sigp_f1_enabled', false)
  const f2Enabled = useFeatureFlag('sigp_f2_enabled', false)
  // El bloque SIGP se muestra si el flag está activo y el rol tiene acceso SIGP.
  const mostrarSigp = sigpEnabled && !!user?.rol && accesoSIGP(user.rol as Rol)
  // Módulo Tareas (SB2, 14-ago): grupo propio entre SST y SIGP — flag +
  // veTareasUI (los 9 roles del panel). Badge = misTareas + balones (mismo
  // hook que alimenta la página /tareas y el pop-up RecordatorioTareas).
  const tareasEnabled = useFeatureFlag('sigp_tareas_enabled', false)
  const mostrarTareas = tareasEnabled && veTareasUI(user?.rol)
  // Módulo Licitaciones (1.4, 21-ago): grupo propio. Default in-app FALSE —
  // sale oculto aunque el parámetro de Remote Config no exista todavía.
  // El flag SOLO oculta el ítem: la ruta responde por URL directa si el rol
  // lo permite, y quien protege de verdad son las reglas.
  const licitacionesEnabled = useFeatureFlag('sigp_licitaciones_enabled', false)
  const mostrarLicitaciones = licitacionesEnabled && veLicitacionesUI(user?.rol)
  const porRevisar = useSinRevisarLicitaciones(mostrarLicitaciones)
  const textoPorRevisar = !porRevisar || porRevisar.cuantos === 0 ? '' :
    `${porRevisar.cuantos} sin revisar`
    + (porRevisar.dias === null ? '' : `; el más antiguo espera hace ${porRevisar.dias} día${porRevisar.dias === 1 ? '' : 's'}`)
  // Acciones de mejora / NC (AC/AP, Fase 1): grupo propio, solo gestion_integral +
  // admin. Default in-app FALSE (oculto hasta que Giovanny cree el parámetro).
  const accionesEnabled = useFeatureFlag('sigp_acciones_enabled', false)
  const mostrarAcciones = accionesEnabled && veAccionesMejoraUI(user?.rol)
  // Actas de entrega de EPP (SST-FT-AEP-18): grupo propio, solo gestion_integral +
  // admin. Default in-app FALSE (oculto hasta que Giovanny cree el parámetro).
  const eppEnabled = useFeatureFlag('sigp_epp_enabled', false)
  const mostrarEpp = eppEnabled && veEppUI(user?.rol)
  const { misTareas, balones, vencidas } = useTareasPendientes(mostrarTareas, user?.uid)
  // 07-sep — badge de la cola de Verificación SST (hallazgo Tesoro III):
  // montado SOLO para quien puede LEER la proyección (cero lecturas ajenas).
  const pendientesVerificacion = usePendientesVerificacionSst(veVerificacionSstUI(user?.rol))
  const badgeTareas = misTareas + balones
  // Pipeline (23-jul): contadores vivos de pendientes sin código — badges
  // clickeables en Visitas y Cotizaciones.
  const { visitasPendientes, cotizacionesPendientes } = usePendientesSigp(mostrarSigp)
  const badgeSigp = (to: string) =>
    to === '/sigp/visitas' ? visitasPendientes : to === '/sigp/cotizaciones' ? cotizacionesPendientes : 0
  // Proyectos (F2.1.a) exige además su propio flag + rol de gestión de proyectos.
  // Panel de Marcela (23-jul): el sidebar de gerencia_administrativa queda
  // ENFOCADO en su ciclo — del grupo SIGP solo Clientes y Cotizaciones (esta
  // en solo lectura); Panel/Solicitudes/Visitas/Proyectos no le aplican. Las
  // RUTAS siguen vivas (la bandeja enlaza a la ficha del proyecto para
  // aprobar preliquidación) — solo se despeja la navegación.
  const ocultosParaGerenciaAdm = ['/sigp/panel', '/sigp/solicitudes', '/sigp/visitas', '/sigp/proyectos']
  const actividadesEnabled = useFeatureFlag('sigp_actividades_enabled', false)
  const visibleSigpItems = sigpNavItems.filter(item =>
    (item.to !== '/sigp/proyectos' || (f2Enabled && veProyectosUI(user?.rol)))
    && (item.to !== '/sigp/actividades' || (actividadesEnabled && veActividadesUI(user?.rol)))
    && (user?.rol !== 'gerencia_administrativa' || !ocultosParaGerenciaAdm.includes(item.to)))
  // Bloque 6: "Obras" vive SIEMPRE en el bloque SST (vista informativa; las
  // obras nacen de los proyectos SIGP). Mismos roles de siempre (veObras).
  const visibleItems = navItems.filter(item => item.ve(user?.rol))

  return (
    <aside
      className={`print:hidden fixed inset-y-0 left-0 z-50 lg:static lg:z-auto h-screen bg-white border-r border-gray-200 text-gray-700 flex flex-col transition-all duration-300 w-60 ${
        collapsed ? 'lg:w-16' : 'lg:w-60'
      } ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}
    >
      {/* Brand */}
      <div className="flex items-center gap-3 px-4 py-5 border-b border-gray-100">
        <img
          src="/logo-neg.png"
          alt="NEG Ingeniería"
          className="flex-shrink-0 w-9 h-9 object-contain"
        />
        {!collapsed && (
          <span className="font-display font-bold text-[15px] leading-tight tracking-tight text-gray-900">
            NEG Ingeniería
            <br />
            <span className="text-gray-400 font-sans font-medium text-[11px] uppercase tracking-wider">
              Panel del Sistema de Gestión Integral
            </span>
          </span>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 py-4 space-y-1 px-2 overflow-y-auto">
        {/* Título de la sección SST — mismo estilo que el de SIGP */}
        {!collapsed && visibleItems.length > 0 && (
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
            SST
          </p>
        )}
        {visibleItems.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                isActive
                  ? 'bg-brand-50 text-brand-700 font-semibold'
                  : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
              }`
            }
          >
            <span className="flex-shrink-0 relative">
              {item.icon}
              {/* Badge compacto cuando el sidebar está colapsado */}
              {collapsed && item.to === '/registros' && pendientesRegistros > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center">
                  {pendientesRegistros > 9 ? '9+' : pendientesRegistros}
                </span>
              )}
              {collapsed && item.to === '/usuarios' && pendientesTecnicos > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-amber-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center">
                  {pendientesTecnicos > 9 ? '9+' : pendientesTecnicos}
                </span>
              )}
              {collapsed && item.to === '/verificacion-contratistas' && pendientesVerificacion > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-orange-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center">
                  {pendientesVerificacion > 9 ? '9+' : pendientesVerificacion}
                </span>
              )}
            </span>
            {!collapsed && (
              <span className="flex items-center justify-between flex-1">
                <span>{item.label}</span>
                {item.to === '/registros' && pendientesRegistros > 0 && (
                  <span className="ml-auto bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                    {pendientesRegistros > 99 ? '99+' : pendientesRegistros}
                  </span>
                )}
                {item.to === '/usuarios' && pendientesTecnicos > 0 && (
                  <span className="ml-auto bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                    {pendientesTecnicos > 99 ? '99+' : pendientesTecnicos}
                  </span>
                )}
                {item.to === '/verificacion-contratistas' && pendientesVerificacion > 0 && (
                  <span className="ml-auto bg-orange-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center"
                    title="Contratistas por verificar — el aval habilita la liquidación">
                    {pendientesVerificacion > 99 ? '99+' : pendientesVerificacion}
                  </span>
                )}
              </span>
            )}
          </NavLink>
        ))}

        {/* Grupo Tareas (SB2, 14-ago) — entre SST y SIGP: asignación + balón
            en cancha, disponible a los 9 roles del panel (gated por flag). */}
        {mostrarTareas && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Tareas
              </p>
            )}
            <NavLink
              to="/tareas"
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`
              }
            >
              <span className="flex-shrink-0 relative">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
                </svg>
                {collapsed && badgeTareas > 0 && (
                  <span
                    onClick={e => { e.preventDefault(); e.stopPropagation(); navigate(vencidas > 0 ? '/tareas?vencidas=1' : '/tareas?pendientes=1'); onNavigate?.() }}
                    className={`absolute -top-1 -right-1 w-4 h-4 rounded-full cursor-pointer ${vencidas > 0 ? 'bg-red-600' : 'bg-orange-500'}`}
                    title={vencidas > 0 ? `Tareas pendientes — ${vencidas} vencida${vencidas === 1 ? '' : 's'}` : 'Tareas pendientes'} />
                )}
              </span>
              {!collapsed && (
                <span className="flex items-center justify-between flex-1">
                  <span>Tareas</span>
                  {badgeTareas > 0 && (
                    <span
                      onClick={e => { e.preventDefault(); e.stopPropagation(); navigate('/tareas?pendientes=1'); onNavigate?.() }}
                      title="Tareas y balones pendientes — clic para verlas"
                      className="ml-auto bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center cursor-pointer">
                      {badgeTareas > 99 ? '99+' : badgeTareas}
                    </span>
                  )}
                  {vencidas > 0 && (
                    <span
                      onClick={e => { e.preventDefault(); e.stopPropagation(); navigate('/tareas?vencidas=1'); onNavigate?.() }}
                      title={`${vencidas} tarea${vencidas === 1 ? '' : 's'} vencida${vencidas === 1 ? '' : 's'} — clic para verlas`}
                      className={`${badgeTareas > 0 ? 'ml-1' : 'ml-auto'} bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center cursor-pointer`}>
                      ⚠ {vencidas > 99 ? '99+' : vencidas}
                    </span>
                  )}
                </span>
              )}
            </NavLink>
          </div>
        )}

        {/* Grupo ACCIONES DE MEJORA / NC (AC/AP, cláusula 10.2 — Fase 1). Gateado por
            sigp_acciones_enabled + veAccionesMejoraUI (espejo de gestionaAcAp()). */}
        {mostrarAcciones && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Acciones de Mejora / NC
              </p>
            )}
            <NavLink
              to="/acciones-mejora"
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`
              }
            >
              <span className="flex-shrink-0">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </span>
              {!collapsed && <span>Acciones de Mejora / NC</span>}
            </NavLink>
          </div>
        )}

        {/* Grupo ACTAS DE ENTREGA DE EPP (SST-FT-AEP-18). Gateado por sigp_epp_enabled +
            veEppUI (espejo de gestionaEpp() en firestore.rules). */}
        {mostrarEpp && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Actas EPP
              </p>
            )}
            {[
              { to: '/actas-epp', label: 'Actas de entrega', end: true },
              { to: '/actas-epp/catalogo', label: 'Catálogo EPP', end: false },
            ].map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`
                }
              >
                <span className="flex-shrink-0">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                </span>
                {!collapsed && <span>{item.label}</span>}
              </NavLink>
            ))}
          </div>
        )}

        {/* Grupo LICITACIONES (1.4, 21-ago) — frente de contratación pública,
            fuera del SIGP: no es operación de proyectos. Gateado por
            sigp_licitaciones_enabled + veLicitacionesUI (espejo exacto de
            gestionaLicitaciones() en firestore.rules). */}
        {mostrarLicitaciones && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Licitaciones
              </p>
            )}
            <NavLink
              to="/licitaciones"
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`
              }
            >
              <span className="flex-shrink-0 relative">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 11h.01M15 11h.01" />
                </svg>
                {collapsed && textoPorRevisar !== '' && (
                  <span title={textoPorRevisar}
                    className="absolute -top-1 -right-1 w-4 h-4 bg-orange-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center">
                    {porRevisar!.cuantos > 9 ? '9+' : porRevisar!.cuantos}
                  </span>
                )}
              </span>
              {!collapsed && (
                <span className="flex items-center justify-between flex-1">
                  <span>Licitaciones</span>
                  {textoPorRevisar !== '' && (
                    <span
                      onClick={e => { e.preventDefault(); e.stopPropagation(); navigate('/licitaciones?seccion=radar'); onNavigate?.() }}
                      title={textoPorRevisar}
                      aria-label={textoPorRevisar}
                      className="bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap cursor-pointer">
                      {porRevisar!.cuantos}{porRevisar!.dias === null ? '' : ` · ${porRevisar!.dias} d`}
                    </span>
                  )}
                </span>
              )}
            </NavLink>
          </div>
        )}

        {/* Sección SIGP — solo si el feature flag de Remote Config está encendido
            (sigp_f1_enabled) y el usuario tiene acceso SIGP (accesoSIGP). Si lo
            tiene, ve TODOS los ítems SIGP; la granularidad fina por vista se
            maneja dentro de cada página, no aquí. */}
        {mostrarSigp && (() => {
          return (
            <div className="mt-4 pt-4 border-t border-gray-100">
              {!collapsed && (
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                  SIGP
                </p>
              )}
              {visibleSigpItems.map(item => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                      isActive
                        ? 'bg-brand-50 text-brand-700 font-semibold'
                        : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                    }`
                  }
                >
                  <span className="flex-shrink-0 relative">
                    {item.icon}
                    {/* Pipeline: badge compacto colapsado (pendientes sin código) */}
                    {collapsed && badgeSigp(item.to) > 0 && (
                      <span className="absolute -top-1 -right-1 w-4 h-4 bg-orange-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center">
                        {badgeSigp(item.to) > 9 ? '9+' : badgeSigp(item.to)}
                      </span>
                    )}
                  </span>
                  {!collapsed && (
                    <span className="flex items-center justify-between flex-1">
                      <span>{item.label}</span>
                      {/* Pipeline: badge CLICKEABLE — lleva a la lista filtrada
                          de pendientes (?pendientes=1) */}
                      {badgeSigp(item.to) > 0 && (
                        <span
                          onClick={e => { e.preventDefault(); e.stopPropagation(); navigate(`${item.to}?pendientes=1`); onNavigate?.() }}
                          title={item.to === '/sigp/visitas' ? 'Visitas pendientes de agendar — clic para verlas' : 'Cotizaciones pendientes de diligenciar — clic para verlas'}
                          className="ml-auto bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center cursor-pointer">
                          {badgeSigp(item.to) > 99 ? '99+' : badgeSigp(item.to)}
                        </span>
                      )}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          )
        })()}

        {/* Sección ADMINISTRATIVA (Bloque 1, 22-jul-2026) — grupo propio, fuera
            de la gestión de proyectos SIGP: continuación del ciclo tras el
            handoff. Mismos flags que Proyectos (F2); roles: gerencia
            administrativa (opera), admin y gerencia general (lectura). */}
        {/* #3 Horario (07-ago): el grupo se abre si el rol ve la bandeja
            administrativa O la de horario — gestion_integral y
            director_proyectos entran SOLO por Horario; cada ítem conserva
            su propio gate. OC2 (22-oct): también se abre por veOcUI — al
            mover acá "Órdenes de compra", auxiliar/director entran SOLO por
            ese ítem (sin esta vía, el movimiento se los habría escondido). */}
        {sigpEnabled && f2Enabled && (veFacturacionUI(user?.rol) || veHorarioUI(user?.rol) || puedeGestionarEmpleadosUI(user?.rol) || veOcUI(user?.rol)) && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            {!collapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Administrativa
              </p>
            )}
            {veFacturacionUI(user?.rol) && (
            <NavLink
              to="/administrativa/facturacion"
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`
              }
            >
              <span className="flex-shrink-0">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
                </svg>
              </span>
              {!collapsed && <span>Gestión Administrativa</span>}
            </NavLink>
            )}

            {/* Compras C1 (22-jul-2026 en adelante): proveedores — solo
                gerencia_administrativa/admin (no gerencia_general, que aquí
                es lectura del ciclo pero no opera compras). */}
            {puedeGestionarComprasUI(user?.rol) && (
              <NavLink
                to="/administrativa/proveedores"
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`
                }
              >
                <span className="flex-shrink-0">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                  </svg>
                </span>
                {!collapsed && <span>Proveedores</span>}
              </NavLink>
            )}

            {/* Órdenes de compra (movida del grupo SIGP el 22-oct-2026 —
                régimen OC2: la cola la resuelve gerencia_administrativa y el
                documento se emite contra un proveedor). MISMA ruta y MISMO
                gate de siempre: solo cambió de sección en el menú. */}
            {veOcUI(user?.rol) && (
              <NavLink
                to="/sigp/ordenes-compra"
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`
                }
              >
                <span className="flex-shrink-0">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M3 3h1.5l1.5 12.75h12l1.5-9H6.75M8.25 19.5a.75.75 0 11-1.5 0 .75.75 0 011.5 0zm9 0a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
                  </svg>
                </span>
                {!collapsed && <span>Órdenes de compra</span>}
              </NavLink>
            )}

            {/* #3 Horario y asistencia (07-ago): reportes de reloj +
                ausentismos — todas las gerencias + admin (veHorarioUI). */}
            {veHorarioUI(user?.rol) && (
              <NavLink
                to="/administrativa/horario"
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`
                }
              >
                <span className="flex-shrink-0">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </span>
                {!collapsed && <span>Horario y asistencia</span>}
              </NavLink>
            )}

            {/* Maestro de empleados directos (RRHH): solo admin,
                gestion_integral y gerencia_administrativa. */}
            {puedeGestionarEmpleadosUI(user?.rol) && (
              <NavLink
                to="/administrativa/empleados"
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`
                }
              >
                <span className="flex-shrink-0">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2M15 11h3m-3 4h2" />
                  </svg>
                </span>
                {!collapsed && <span>Empleados</span>}
              </NavLink>
            )}
          </div>
        )}
      </nav>

      {/* Footer */}
      {!collapsed && (
        <div className="px-4 py-3 border-t border-gray-100">
          <p className="font-slogan italic text-[11px] text-brand-700 leading-tight">
            Ingeniería que cambia el mundo
          </p>
          <p className="text-[10px] text-gray-400 mt-1">NEG Ingeniería · v2</p>
        </div>
      )}
    </aside>
  )
}
