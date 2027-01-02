/**
 * Capa de permisos de UI del panel, derivada de la matriz de acceso por rol
 * validada con Giovanny (sub-bloque 0.6.a-ter). Es la fuente única de verdad
 * para mostrar/ocultar secciones (sidebar/rutas) y botones de acción.
 *
 * - `veX(rol)`   → la página/sección es visible para ese rol.
 * - `puedeX(rol)` → se muestran los botones de acción correspondientes.
 *
 * Los helpers aceptan `string | undefined` (el `user?.rol` crudo) para no
 * requerir casts en los call sites. Esto es SOLO UX: las reglas de Firestore
 * son el backstop real de seguridad.
 *
 * Roles fuera de la matriz de 6 columnas (confirmado con Giovanny; hoy sin
 * usuarios asignados):
 *  - director_proyectos → espeja a `auxiliar_proyectos` (rol de proyectos).
 *  - residente_sst, gestion_integral → como `sst` en las vistas SST.
 *
 * `admin` y `sst` quedan exactamente igual que antes de F0.
 */
import type { Rol } from './roles'

function en(rol: string | undefined, roles: readonly Rol[]): boolean {
  return rol != null && (roles as readonly string[]).includes(rol)
}

// ────────────────────────────────────────────────────────────────────────────
// VISIBILIDAD de páginas / secciones (sidebar + rutas)
// ────────────────────────────────────────────────────────────────────────────

export const ROLES_VE_DASHBOARD_SST: Rol[] = [
  'admin', 'sst', 'gerencia_general', 'residente_sst', 'gestion_integral',
]
export const ROLES_VE_REGISTROS: Rol[] = [
  'admin', 'sst', 'gerencia_general', 'residente_sst', 'gestion_integral',
]
export const ROLES_VE_REPORTES: Rol[] = [
  'admin', 'sst', 'gerencia_general', 'residente_sst', 'gestion_integral',
]
export const ROLES_VE_TECNICOS: Rol[] = [
  'admin', 'sst', 'gerencia_general',
  'auxiliar_proyectos', 'director_proyectos',
  'residente_sst', 'gestion_integral',
]
// Hotfix A (23-jul-2026): Obras es una vista SST/administrativa — los roles
// de PROYECTOS (auxiliar/director/operacion_comercial) trabajan en Proyectos
// y ya no la ven. `gerencia_general` queda DENTRO en lectura (alta dirección,
// supervisión — decisión de Giovanny). La creación manual quedó restringida
// a admin (escotilla) y respaldada por la regla de `obras` (create solo
// admin, o gestor con origen:'sigp' — la obra-espejo del flujo).
export const ROLES_VE_OBRAS: Rol[] = [
  'admin', 'sst', 'residente_sst', 'gestion_integral', 'gerencia_administrativa',
  'gerencia_general',
]
export const ROLES_VE_CONTRATISTAS: Rol[] = [
  'admin', 'gerencia_general',
  'auxiliar_proyectos', 'director_proyectos', 'operacion_comercial',
  'gerencia_administrativa',
  // 21-sep: GI necesita la página para ejercer la habilitación (abajo) —
  // sin verla, el botón restaurado no existe. Como admin, Ingrid la veía;
  // el cambio de rol se la quitó sin restituirla (contratistas no estuvo
  // en la auditoría de uso pre-cambio).
  'gestion_integral',
]

export const veDashboardSST = (rol: string | undefined) => en(rol, ROLES_VE_DASHBOARD_SST)
export const veRegistros = (rol: string | undefined) => en(rol, ROLES_VE_REGISTROS)
export const veReportes = (rol: string | undefined) => en(rol, ROLES_VE_REPORTES)
export const veTecnicos = (rol: string | undefined) => en(rol, ROLES_VE_TECNICOS)
export const veObras = (rol: string | undefined) => en(rol, ROLES_VE_OBRAS)
export const veContratistas = (rol: string | undefined) => en(rol, ROLES_VE_CONTRATISTAS)

// ────────────────────────────────────────────────────────────────────────────
// ACCIONES (mostrar/ocultar botones)
// ────────────────────────────────────────────────────────────────────────────

// Aprobar/rechazar formularios. Incluye gestion_integral y residente_sst
// (escritura respaldada por puedeRevisarFormularios() en las reglas Firestore,
// separado de puedeAdministrarSST() para no otorgar gestión de users).
export const ROLES_APROBAR_REGISTROS: Rol[] = ['admin', 'sst', 'gestion_integral', 'residente_sst']

// Editar/eliminar contratistas: solo admin (UI más estricta que las
// reglas a propósito — defensa en profundidad).
export const ROLES_GESTIONA_CONTRATISTAS: Rol[] = ['admin']

// Editar la IDENTIDAD del contratista (14-oct, OK de Giovanny — cuarto
// permiso que le faltaba a GI, hallado por el barrido): quien inscribe
// corrige — Ingrid inscribía y avalaba pero un nombre o NIT mal tecleado
// exigía pedirle la corrección a alguien más. Verificado antes de construir:
// el NIT solo vive en el doc del contratista; aguas abajo hay COPIAS
// CONGELADAS deliberadas (asignacion.contratista_documento se fija al
// asignar — evidencia del momento) que no deben seguirlo. Cada corrección
// deja traza en historial[] (entradaCorreccionIdentidad). Espejo de la vía
// nueva de update en firestore.rules. ELIMINAR sigue admin-only.
export const ROLES_EDITA_CONTRATISTAS: Rol[] = ['admin', 'gestion_integral']
export const puedeEditarContratistasUI = (rol: string | undefined) => en(rol, ROLES_EDITA_CONTRATISTAS)

// Inscribir (crear) contratistas (22-sep, modelo del aval de Giovanny):
// admin + gestion_integral — Ingrid también inscribe, no solo avala.
// En reglas la vía de create es más amplia (gestores + GI); la UI sigue
// más estricta a propósito.
export const ROLES_INSCRIBE_CONTRATISTAS: Rol[] = ['admin', 'gestion_integral']

// Nómina precargada del contratista (PR A, diseño 22-sep): la carga y el
// retiro los hace quien inscribe — el sub-doc privado/nomina lo permite
// también a gestores en reglas (mismo camino del CRUD), pero la UI de
// nómina es del SGI (más estricta a propósito).
export const ROLES_GESTIONA_NOMINA: Rol[] = ['admin', 'gestion_integral']

// ── Gestión de TÉCNICOS en la página Usuarios (PR C del diseño 22-sep) ──
// Destape: aprobar/rechazar pendientes, asignar obras + fijar empleador,
// activar/desactivar. ESPEJO EXACTO de puedeAdministrarSST() en reglas
// (decisión 1 de Giovanny: sst ya aprueba técnicos desde la app — excluirlo
// del panel sería hacer el mismo trabajo por un camino y no por el otro;
// una sola fuente de verdad). La INFRAESTRUCTURA sigue admin-only: invitar
// usuarios del panel, ⇄ Rol (rompería claims) y ✎ Firma.
export const ROLES_GESTIONA_TECNICOS: Rol[] = ['admin', 'sst', 'gestion_integral']
export const puedeGestionarTecnicosUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_TECNICOS)

// Habilitar/deshabilitar contratistas — MODELO DEL AVAL (22-sep, decisión
// Giovanny, patrón del aprobador de respaldo de preliquidaciones):
//   · TITULAR: gestion_integral (el aval es responsabilidad del SGI según
//     la Caracterización) — habilita sin salvedad.
//   · RESPALDO: gerencia_general, gerencia_administrativa y admin — pueden
//     actuar si el titular no está, SIEMPRE con salvedad obligatoria
//     escrita (queda en la misma entrada del historial). Quienes podían
//     habilitar antes del modelo pasaron a respaldo, no se quitaron.
// Espejo exacto de las dos vías por-campo de `contratistas` en reglas.
export const ROLES_TITULAR_HABILITACION: Rol[] = ['gestion_integral']
export const ROLES_HABILITA_CONTRATISTAS: Rol[] = [
  'gestion_integral', 'gerencia_administrativa', 'gerencia_general', 'admin',
]

// Crear/editar/desactivar clientes (dominio comercial, F1). Alineado con
// `puedeGestionarProyectos()` de firestore.rules — los mismos roles que
// escribirán en `clientes`/`lpus` (ver 1.1.e). La visibilidad de la página
// se controla aparte con accesoSIGP().
export const ROLES_GESTIONA_CLIENTES: Rol[] = [
  'admin', 'gerencia_general', 'operacion_comercial',
  'auxiliar_proyectos', 'director_proyectos',
]

export const puedeAprobarRegistros = (rol: string | undefined) => en(rol, ROLES_APROBAR_REGISTROS)
export const puedeGestionarContratistasUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_CONTRATISTAS)
export const puedeInscribirContratistas = (rol: string | undefined) => en(rol, ROLES_INSCRIBE_CONTRATISTAS)
export const puedeGestionarNominaUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_NOMINA)
export const puedeHabilitarContratistas = (rol: string | undefined) => en(rol, ROLES_HABILITA_CONTRATISTAS)
/** Titular del aval (habilita sin salvedad); habilitador no-titular = respaldo (salvedad obligatoria). */
export const esTitularHabilitacion = (rol: string | undefined) => en(rol, ROLES_TITULAR_HABILITACION)
export const puedeGestionarClientesUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_CLIENTES)
// La gestión de LPU (importar, versionar) usa los mismos roles que la de
// clientes (comercial/proyectos), alineado con puedeGestionarProyectos().
export const puedeGestionarLpusUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_CLIENTES)
// Registrar/gestionar solicitudes: mismos roles (comercial/proyectos),
// alineado con puedeGestionarProyectos() de firestore.rules.
export const puedeGestionarSolicitudesUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_CLIENTES)
// Programar/ejecutar visitas técnicas: mismos roles (comercial/proyectos).
export const puedeGestionarVisitasUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_CLIENTES)
// Crear/gestionar cotizaciones: mismos roles (comercial/proyectos).
export const puedeGestionarCotizacionesUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_CLIENTES)
// ── §16 (ii, 07-ago): la frontera de comercial es la COTIZACIÓN — proyectos
// es dominio de ejecución. Gestión de proyectos espeja puedeCrearProyectos()
// de firestore.rules (4 roles, SIN operacion_comercial). El nacimiento del
// proyecto es server-side (CF crearProyectoAlAprobar).
export const ROLES_GESTIONA_PROYECTOS: Rol[] = [
  'admin', 'gerencia_general', 'director_proyectos', 'auxiliar_proyectos',
]
export const puedeGestionarProyectosUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_PROYECTOS)

// SEGREGACIÓN DE FUNCIONES (F2.1.c): aprobar la preliquidación y registrar el
// anticipo girado es de gerencia_administrativa (quien define ≠ quien
// desembolsa). `admin` se incluye como rol de infraestructura, igual que en
// ROLES_HABILITA_CONTRATISTAS. Respaldado por la regla hasOnly de `proyectos`.
// ── Módulo Gerencia Administrativa · Bloque 1 (facturación) ──
// La vista "Facturación y Pagos" la VEN gerencia_administrativa (opera),
// admin y gerencia_general (lectura). REGISTRAR factura: SOLO
// gerencia_administrativa (segregación: ni proyectos ni admin ejecutan la
// acción desde la UI; la regla Firestore la respalda por hasOnly).
export const ROLES_VE_FACTURACION: Rol[] = ['admin', 'gerencia_general', 'gerencia_administrativa']
export const veFacturacionUI = (rol: string | undefined) => en(rol, ROLES_VE_FACTURACION)
export const puedeRegistrarFacturaUI = (rol: string | undefined) => rol === 'gerencia_administrativa'
// ── Bloque 3b — liquidación del contratista ──
// LIQUIDAR: solo gerencia_administrativa (misma segregación que factura/pago).
// Las compras/reembolsos las CAPTURAN los gestores durante el proyecto
// (usa puedeGestionarProyectosUI en el call site).
export const puedeLiquidarUI = (rol: string | undefined) => rol === 'gerencia_administrativa'
// ── Bloque final — cierre del proyecto ──
// CERRAR: gerencia_administrativa (formaliza el ciclo) + admin (infra).
export const puedeCerrarProyectoUI = (rol: string | undefined) =>
  rol === 'gerencia_administrativa' || rol === 'admin'

// ── Gate SST (Administrativa · Bloque 3a) ──
// La cola "Verificación de contratistas" la VEN sst/residente_sst (opera) y
// admin (lectura de infraestructura). MARCAR el gate: SOLO sst/residente_sst
// (respaldado por reglas: su único campo de escritura en proyectos).
// 07-sep (decisión Giovanny): gestion_integral OPERA la verificación — la
// habilitación de contratistas es del SGI según la Caracterización; el 3a la
// dejó afuera por descuido de contemplación (a diferencia del respaldo de
// preliquidación del PR #45, donde GI sí se incluyó a propósito). Admin sigue
// en SOLO LECTURA: una traza "admin" no dice quién actuó ni con qué autoridad.
export const ROLES_VE_VERIFICACION_SST: Rol[] = ['admin', 'sst', 'residente_sst', 'gestion_integral']
export const veVerificacionSstUI = (rol: string | undefined) => en(rol, ROLES_VE_VERIFICACION_SST)
export const puedeMarcarSstGateUI = (rol: string | undefined) =>
  rol === 'sst' || rol === 'residente_sst' || rol === 'gestion_integral'

// Nota que lee el contratista: quienes marcan el gate, y admin (solo la nota).
export const puedeEditarNotaContratistaUI = (rol: string | undefined) =>
  puedeMarcarSstGateUI(rol) || rol === 'admin'

// Aval SST por FORMATOS FÍSICOS (con evidencia obligatoria): SOLO
// gestion_integral — es quien da fe de que los formatos en papel existen y
// quién los custodia. sst/residente_sst conservan el aval por app, pero NO
// esta vía (la regla de Firestore lo exige). Admin y las gerencias, solo lectura.
export const ROLES_AVALA_FISICO: Rol[] = ['gestion_integral']
export const puedeAvalarFisicoUI = (rol: string | undefined) => en(rol, ROLES_AVALA_FISICO)

// Aprobación de preliquidación (23-jul-2026, respaldo controlado): la titular
// es gerencia_administrativa; gerencia_general, gestion_integral y admin son
// APROBADORES DE RESPALDO — su aprobación exige `salvedad` (por qué no la
// hizo la gerente administrativa). Los roles de PROYECTOS jamás aprueban
// (proyectos define; que apruebe la misma área rompe la segregación).
export const ROLES_APRUEBA_PRELIQUIDACION: Rol[] = [
  'gerencia_administrativa', 'gerencia_general', 'gestion_integral', 'admin',
]
export const puedeAprobarPreliquidacionUI = (rol: string | undefined) => en(rol, ROLES_APRUEBA_PRELIQUIDACION)
/** ¿La aprobación de este rol es de RESPALDO? (exige salvedad obligatoria). */
export const aprobacionRequiereSalvedad = (rol: string | undefined) =>
  puedeAprobarPreliquidacionUI(rol) && rol !== 'gerencia_administrativa'
// Visibilidad del módulo Proyectos (§16 ii): espeja puedeVerProyectos() de
// firestore.rules — los 6 roles de ejecución/dirección, SIN operacion_comercial
// (su frontera es la cotización; el chip PRY de la cotización queda informativo
// no-navegable). Gatea ruta, sidebar y la carga de `proyectos` del Panel.
export const ROLES_VE_PROYECTOS: Rol[] = [
  'admin', 'gerencia_general', 'gerencia_administrativa',
  'director_proyectos', 'auxiliar_proyectos', 'gestion_integral',
]
export const veProyectosUI = (rol: string | undefined) => en(rol, ROLES_VE_PROYECTOS)

// ── Módulo Compras (C1) — proveedores ──
// Registrar/editar proveedores y su información bancaria: gerencia_administrativa
// OPERA (Marcela); admin respalda (infraestructura). Alineado con
// gestionaCompras() de firestore.rules.
export const ROLES_GESTIONA_COMPRAS: Rol[] = ['gerencia_administrativa', 'admin']
export const puedeGestionarComprasUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_COMPRAS)

// ── Módulo Compras (C2) — órdenes de compra ──
// Alineado con puedeCrearOC()/apruebaOC()/puedeVerOC() de firestore.rules:
// crea el operativo de proyectos (mínimo privilegio, sin comercial ni sst);
// aprueba GP/GG/admin (aprobador ≠ creador, o salvedad); ve además
// gerencia_administrativa y gestion_integral (lectura, sin escritura).
export const ROLES_CREA_OC: Rol[] = [
  'auxiliar_proyectos', 'director_proyectos', 'gerencia_general', 'admin',
]
export const puedeCrearOcUI = (rol: string | undefined) => en(rol, ROLES_CREA_OC)
// LEGACY (régimen anterior a oct-2026): la aprobación previa se reemplazó
// por la revisión de administrativa (OC2). Se conserva SOLO para anular
// las OCs que siguen en `aprobada` — espeja apruebaOC() de reglas.
export const ROLES_APRUEBA_OC: Rol[] = ['director_proyectos', 'gerencia_general', 'admin']
export const apruebaOcUI = (rol: string | undefined) => en(rol, ROLES_APRUEBA_OC)
// OC2 — el gate nuevo: REVISA gerencia_administrativa (titular) + GG y
// admin como respaldo (respaldo que revisa lo propio → salvedad, como en
// preliquidación). Espeja revisaOC() de reglas.
export const ROLES_REVISA_OC: Rol[] = ['gerencia_administrativa', 'gerencia_general', 'admin']
export const puedeRevisarOcUI = (rol: string | undefined) => en(rol, ROLES_REVISA_OC)
// OC2 — marcar la compra pasa de Marcela a Paula (quien valida no recibe).
// Espeja marcaCompraOC() de reglas.
export const ROLES_MARCA_COMPRA_OC: Rol[] = ['auxiliar_proyectos', 'admin']
export const puedeMarcarCompraOcUI = (rol: string | undefined) => en(rol, ROLES_MARCA_COMPRA_OC)
export const ROLES_VEN_OC: Rol[] = [
  'auxiliar_proyectos', 'director_proyectos', 'gerencia_general',
  'gerencia_administrativa', 'gestion_integral', 'admin',
]
export const veOcUI = (rol: string | undefined) => en(rol, ROLES_VEN_OC)

// ── Panel SIGP — indicador operativo "Margen real" (07-ago) ──
// Editar la meta (`configuracion/indicadores.meta_margen_pct`): SOLO
// gerencia_general/admin — espeja la regla Firestore del mismo doc.
// 21-sep: la meta de MARGEN sigue siendo de GG (decisión deliberada del
// PR #69) — las metas ISO van aparte, abajo.
export const ROLES_EDITA_META_INDICADORES: Rol[] = ['gerencia_general', 'admin']
export const editaMetaIndicadoresUI = (rol: string | undefined) => en(rol, ROLES_EDITA_META_INDICADORES)

// ── Panel SIGP — registro manual de indicadores (21-sep) ──
// La colección `indicadores` (hoy: ind. 5 ambiental/SST, doc sst_YYYY-MM)
// suma a gestion_integral — la Caracterización pone "indicadores" bajo el
// SGI y su dueña de proceso no podía registrar el que más le pertenece.
// Espejo de registraIndicadores() en firestore.rules (la regla además
// conserva a operacion_comercial por la vía heredada puedeGestionarProyectos;
// la UI sigue más estricta a propósito — §16).
export const ROLES_REGISTRA_INDICADORES: Rol[] = [
  'admin', 'gerencia_general', 'auxiliar_proyectos', 'director_proyectos',
  'gestion_integral',
]
export const puedeRegistrarIndicadoresUI = (rol: string | undefined) => en(rol, ROLES_REGISTRA_INDICADORES)

// ── Panel SIGP — metas ISO del tablero (21-sep) ──
// `configuracion/indicadores.metas_iso`: las metas de los 5 indicadores de
// la Caracterización las fija el SGI (gestion_integral) — la regla de GI
// tiene hasOnly que EXCLUYE meta_margen_pct (esa sigue de GG). admin por
// infraestructura. GG podría por la regla genérica de `configuracion`
// (write GG+admin), pero la UI no le ofrece el editor: las metas ISO son
// del SGI (UI más estricta que las reglas a propósito).
export const ROLES_EDITA_METAS_ISO: Rol[] = ['gestion_integral', 'admin']
export const editaMetasIsoUI = (rol: string | undefined) => en(rol, ROLES_EDITA_METAS_ISO)

// ── OC1 — datos de empresa (`configuracion/empresa`, bloque RADICACIÓN del
// PDF de orden de compra). Espeja la regla del match genérico
// configuracion/{docId}: write gerencia_general + admin. Lectura = accesoSIGP
// (la tarjeta se muestra en Gestión Administrativa; Marcela ve, no edita).
export const ROLES_EDITA_CONFIG_EMPRESA: Rol[] = ['gerencia_general', 'admin']
export const editaConfigEmpresaUI = (rol: string | undefined) => en(rol, ROLES_EDITA_CONFIG_EMPRESA)

// ── Validador de horario / asistencia (#3, 07-ago) ──
// Espejo EXACTO de veHorario()/gestionaHorario() de firestore.rules:
// los reportes los ven TODAS las gerencias + admin (decisión Giovanny);
// operan (ausentismos, detalle médico, anulaciones) solo
// gerencia_administrativa + admin. La config (IPs + hora fin) la editan
// GG+admin (regla genérica de `configuracion`, como la meta de margen).
export const ROLES_VE_HORARIO: Rol[] = [
  'gerencia_administrativa', 'gerencia_general', 'gestion_integral',
  'director_proyectos', 'admin',
]
export const veHorarioUI = (rol: string | undefined) => en(rol, ROLES_VE_HORARIO)
export const ROLES_GESTIONA_HORARIO: Rol[] = ['gerencia_administrativa', 'admin']
export const puedeGestionarHorarioUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_HORARIO)

// Registrar / anular AUSENTISMOS (13-oct, OK de Giovanny — tercera vez que a
// GI le faltaba un permiso para su trabajo): se amplía a gestion_integral,
// que registra AT/EL (tipo incapacidad + origen, dato administrativo) SIN
// tocar jamás el dato clínico. Espejo EXACTO de registraAusentismo() en
// firestore.rules y de registraAusentismoPorClaim() en storage.rules.
// El detalle médico (sub-doc privado/detalle y su panel) SIGUE gateado por
// puedeGestionarHorarioUI (gerencia_administrativa + admin) — línea dura
// Ley 1581 intacta: GI no ve ni escribe diagnóstico.
export const ROLES_REGISTRA_AUSENTISMOS: Rol[] = ['gerencia_administrativa', 'gestion_integral', 'admin']
export const puedeRegistrarAusentismoUI = (rol: string | undefined) => en(rol, ROLES_REGISTRA_AUSENTISMOS)

// ── Mantenimiento de precios del catálogo NEG (#2b, 09-ago) ──
// Espejo EXACTO de puedeMantenerCatalogo() de firestore.rules: corrigen y
// ajustan precios SOLO GG + director de proyectos + admin. El ALTA desde el
// cotizador (incorporación CAT-NNNN) sigue con puedeGestionarProyectos().
// La página /sigp/catalogo la VEN todos los roles SIGP (lectura).
export const ROLES_MANTIENE_CATALOGO: Rol[] = ['gerencia_general', 'director_proyectos', 'admin']
export const puedeMantenerCatalogoUI = (rol: string | undefined) => en(rol, ROLES_MANTIENE_CATALOGO)

// ── Módulo Tareas (14-ago) ──
// Espejo EXACTO de las reglas: read de `tareas` = esPersonalPanel() (los 9
// roles del panel; `cliente_final` es futuro y queda fuera hasta revisitar);
// asignar A OTROS = puedeAsignarTareas() (las gerencias + admin, misma
// lectura de "gerencias" que el horario). Auto-tarea y balón: cualquiera.
export const ROLES_VE_TAREAS: Rol[] = [
  'sst', 'admin', 'gerencia_general', 'gerencia_administrativa',
  'operacion_comercial', 'director_proyectos', 'auxiliar_proyectos',
  'residente_sst', 'gestion_integral',
]
export const veTareasUI = (rol: string | undefined) => en(rol, ROLES_VE_TAREAS)
export const ROLES_ASIGNA_TAREAS: Rol[] = [
  'gerencia_general', 'gerencia_administrativa',
  'director_proyectos', 'gestion_integral', 'admin',
]
export const puedeAsignarTareasUI = (rol: string | undefined) => en(rol, ROLES_ASIGNA_TAREAS)

// ── Módulo de Actividades (F1 operación in-house, 17-ago) ──
// Espejo EXACTO de las reglas de `actividades` y `propuestas_actividad`:
// el helper PROPIO del módulo gestionaActividades() en firestore.rules +
// gerencia administrativa (solo lectura, vía gestionaCompras) + el rol
// residente_obra, cuya SEGUNDA concesión explícita es esta (la whitelist
// de rolResidente.test.ts la registra). El residente opera la MISMA
// página con su cliente fijo; las reglas acotan el alcance.
// ⛔ operacion_comercial FUERA (decisión de Giovanny, 18-ago-2026): Karen
// está a cargo únicamente de licitaciones — la operación in-house de
// Claro no es su frente. Antes heredaba puedeGestionarProyectos(); el
// helper propio del módulo cerró esa vía en ambas colecciones.
export const ROLES_VE_ACTIVIDADES: Rol[] = [
  'admin', 'gerencia_general',
  'auxiliar_proyectos', 'director_proyectos', 'gerencia_administrativa',
  'residente_obra',
]
export const veActividadesUI = (rol: string | undefined) => en(rol, ROLES_VE_ACTIVIDADES)
// Gestión (crear/editar/hitos/emisión de propuestas): espejo de las vías
// de write de la regla — gestionaActividades() + el residente (acotado).
export const ROLES_GESTIONA_ACTIVIDADES: Rol[] = [
  'admin', 'gerencia_general',
  'auxiliar_proyectos', 'director_proyectos',
  'residente_obra',
]
export const puedeGestionarActividadesUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_ACTIVIDADES)

// ── Módulo LICITACIONES (1.4, 21-ago-2026) ──
// Espejo EXACTO de los helpers de firestore.rules del sub-bloque 1.2:
//
//   ROLES_VE_LICITACIONES            ⟷ gestionaLicitaciones()
//   ROLES_VE_ECONOMIA_LICITACION     ⟷ veEconomiaLicitacion()
//   ROLES_EDITA_PLANTILLA_LICITACIONES ⟷ editaPlantillaRequisitos()
//
// `operacion_comercial` ESTÁ en el módulo (las licitaciones son su frente,
// decisión del PR #97) y NO está en la economía: quien arma la propuesta no
// ve el techo económico con el que se la evalúa.
export const ROLES_VE_LICITACIONES: Rol[] = [
  'operacion_comercial', 'gerencia_general', 'gerencia_administrativa',
  'director_proyectos', 'admin',
]
export const veLicitacionesUI = (rol: string | undefined) => en(rol, ROLES_VE_LICITACIONES)

// Mismos roles: quien ve el módulo lo opera. La granularidad fina (quién
// aprueba qué) no aplica todavía — el ciclo de una licitación lo lleva una
// sola persona de punta a punta.
export const gestionaLicitacionesUI = (rol: string | undefined) => en(rol, ROLES_VE_LICITACIONES)

// ⛔ CONFIDENCIALIDAD: sin `operacion_comercial`. La pestaña de economía no se
// renderiza NI COMO PLACEHOLDER para quien no la puede ver — un "no tienes
// acceso a Economía" ya revela que el análisis existe y que alguien lo mira,
// que es justamente lo que la segregación quiere evitar. Para Karen la
// pestaña sencillamente no está.
//
// `oferta_neg` NO entra en esta restricción: vive en el documento padre y ella
// la necesita para subir la oferta a SECOP.
export const ROLES_VE_ECONOMIA_LICITACION: Rol[] = [
  'gerencia_general', 'gerencia_administrativa', 'director_proyectos', 'admin',
]
export const veEconomiaLicitacionUI = (rol: string | undefined) =>
  en(rol, ROLES_VE_ECONOMIA_LICITACION)

// Quién puede ESCRIBIR `configuracion/plantilla_requisitos` — la plantilla del
// pliego típico del módulo (A.2a). Espejo de `editaPlantillaRequisitos()`.
//
// ⚠ ES UN SUBCONJUNTO ESTRICTO de quien ve el módulo, y eso tiene consecuencia
// de UI: `operacion_comercial` (Karen) y `gerencia_administrativa` gestionan
// licitaciones pero NO editan la plantilla — quien trabaja contra una lista no
// la define. Por eso el estado "sin plantilla cargada" del checklist se
// BIFURCA: a quien puede escribirla se le ofrece el botón; a quien no, se le
// dice quién la carga y se le deja capturar los requisitos a mano. Un botón
// que la regla va a rechazar con 403 es un botón muerto, y este sub-bloque
// existe justamente para quitar el que dejó el A.2a.
export const ROLES_EDITA_PLANTILLA_LICITACIONES: Rol[] = [
  'gerencia_general', 'director_proyectos', 'admin',
]
export const editaPlantillaLicitacionesUI = (rol: string | undefined) =>
  en(rol, ROLES_EDITA_PLANTILLA_LICITACIONES)

// Quién CIERRA la cola de revisión de gerencia (v1.2, 4-dic-2026). Espejo de
// `cierraRevisionGerencia()` en firestore.rules.
//
// ⚠ ES EL SUBCONJUNTO MÁS ESTRECHO del módulo, y a propósito: la cola existe
// para que una omisión quede mirada por alguien que no es quien la cometió.
// Si la pudiera cerrar quien trabaja el proceso, cerraría la suya. `admin`
// entra porque es la escotilla de siempre, no porque supervise.
//
// JUSTIFICAR es otra cosa y la puede hacer cualquiera del módulo: quien sabe
// qué pasó suele ser quien lo trabajó. Son dos actos de dos personas, y esa
// separación es el punto (ver `RevisionGerencia` en `licitacion.ts`).
export const ROLES_CIERRA_REVISION_GERENCIA: Rol[] = [
  'gerencia_general', 'admin',
]
export const cierraRevisionGerenciaUI = (rol: string | undefined) =>
  en(rol, ROLES_CIERRA_REVISION_GERENCIA)

// Quién ve «Se vencieron»: lo que el área dejó pasar. Es un filtro de PANTALLA,
// no una frontera: los cinco roles del módulo pueden leer los documentos.
export const ROLES_VE_VENCIDOS: Rol[] = [
  'gerencia_general', 'gerencia_administrativa', 'admin',
]
export const veVencidosUI = (rol: string | undefined) => en(rol, ROLES_VE_VENCIDOS)

// Quién ASIGNA el responsable de una licitación (Cambio A, 26-dic-2026).
// Espejo de `asignaLicitacion()` en firestore.rules.
//
// ⚠ POR QUÉ NO ES `gestionaLicitacionesUI`: hoy `responsable_uid` no lo protege
// ninguna regla, así que cualquiera de los cinco roles del módulo podría
// escribírselo a sí mismo. Repartir el trabajo es un acto de quien responde por
// la carga del área, no de quien la recibe — si el asignado se pudiera asignar,
// la asignación no repartiría nada, solo registraría quién llegó primero.
//
// `gerencia_administrativa` y `director_proyectos` NO entran aunque sean
// "gerencias" en otros módulos: el frente de licitaciones lo lleva gerencia
// general con `operacion_comercial`, y meter roles que no miran la cola haría
// más ancha la regla sin que nadie la use. `admin` es la escotilla de siempre.
export const ROLES_ASIGNA_LICITACION: Rol[] = [
  'gerencia_general', 'admin',
]
export const asignaLicitacionUI = (rol: string | undefined) =>
  en(rol, ROLES_ASIGNA_LICITACION)

// El registro de turnos del buscador público y el «deshacer un turno»: revisión
// del filtro, no trabajo diario. Espejo de la lectura de `turnos_buscador`.
export const ROLES_REGISTRO_BUSCADOR: Rol[] = [
  'gerencia_general', 'gerencia_administrativa', 'admin',
]
export const veRegistroBuscadorUI = (rol: string | undefined) =>
  en(rol, ROLES_REGISTRO_BUSCADOR)

// A QUIÉN se le puede asignar un proceso. No es lo mismo que quién asigna:
// el universo de asignables son los roles que PUEDEN ABRIR el proceso.
//
// ⚠ Esto NO se puede resolver con `listarAsignables()` de Tareas: esa función
// filtra por `ROLES_PANEL_WEB`, que incluye `sst`, `auxiliar_proyectos`,
// `residente_sst`, `gestion_integral` y `cliente_final` — ninguno de los cinco
// ve el módulo. Asignarle un proceso a cualquiera de ellos crearía una tarea
// que al abrirla rebota contra `ProtectedRoute` y manda a `/sigp/panel`.
// Un asignado que no puede abrir lo asignado es una asignación rota.
export const esAsignableALicitacion = (rol: string | undefined) =>
  en(rol, ROLES_VE_LICITACIONES)

// ── Módulo Indicadores SG-SST (F1, 22-sep) ──
// Colecciones `indicadores_sst`/`indicador_mediciones` — digitaliza el Plan
// de Evaluación por Indicadores del SG-SST (SST-PLA-EI-24), NO relacionado
// con `indicadores` (el ind. 5 mensual del tablero SIGP, arriba). Lectura
// para el panel + gerencia; escritura solo sst/admin/gestion_integral (el
// rol `tecnico` de la app móvil no entra). Nombres con sufijo _SST a
// propósito, para no confundirse con ROLES_REGISTRA_INDICADORES de arriba.
export const ROLES_VE_INDICADORES_SST: Rol[] = [
  'admin', 'sst', 'gerencia_general', 'residente_sst', 'gestion_integral',
]
export const veIndicadoresSstUI = (rol: string | undefined) => en(rol, ROLES_VE_INDICADORES_SST)

export const ROLES_GESTIONA_INDICADORES_SST: Rol[] = ['sst', 'admin', 'gestion_integral']
export const puedeGestionarIndicadoresSstUI = (rol: string | undefined) =>
  en(rol, ROLES_GESTIONA_INDICADORES_SST)

// ── Maestro de empleados directos (RRHH) ──
// Colección `empleados_directos` — personal DIRECTO de NEG (NO la nómina de
// contratistas). Datos personales (nombre + cédula, Ley 1581): la lectura se
// limita a los MISMOS 3 roles que gestionan (espejo de gestionaEmpleados() en
// firestore.rules). Los roles del SIGP que consuman el maestro (p. ej. Horario)
// se agregan cuando el SIGP lo pida — no antes.
export const ROLES_GESTIONA_EMPLEADOS: Rol[] = ['admin', 'gestion_integral', 'gerencia_administrativa']
export const puedeGestionarEmpleadosUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_EMPLEADOS)

// ── Acciones de mejora / No conformidades (AC/AP — cláusula 10.2, Fase 1) ──
// Colección `acciones_mejora` — matriz SGI-MT-ACP-26. El detalle de una NC es
// sensible: lectura y escritura SOLO para Gestión Integral y admin (la tarea
// PHVA de F2 llevará solo la actividad + el enlace, no el detalle). El
// enganche de `sst` desde un rechazo es F2.
// ESPEJO EXACTO de gestionaAcAp() en firestore.rules:
//   ROLES_GESTIONA_ACAP ⟷ gestionaAcAp()
export const ROLES_GESTIONA_ACAP: Rol[] = ['gestion_integral', 'admin']
export const puedeGestionarAcapUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_ACAP)
export const veAccionesMejoraUI = puedeGestionarAcapUI

// ── Actas de entrega de EPP (SST-FT-AEP-18) ──
// Colecciones `actas_epp` (cédula + firma del colaborador: dato personal,
// Ley 1581) y `catalogo_epp`. Escriben y leen las actas SOLO Gestión Integral
// y admin; el catálogo lo lee todo el personal del panel y lo edita el mismo
// par. ESPEJO EXACTO de gestionaEpp() en firestore.rules:
//   ROLES_GESTIONA_EPP ⟷ gestionaEpp()
export const ROLES_GESTIONA_EPP: Rol[] = ['gestion_integral', 'admin']
export const puedeGestionarEppUI = (rol: string | undefined) => en(rol, ROLES_GESTIONA_EPP)
export const veEppUI = puedeGestionarEppUI

// ── Corrección de clasificación de preventivos (07-nov-2026) ──
// GG/GA/admin — quien captura no se corrige a sí misma (Paula registra,
// gerencia corrige). Espejo de la vía de corrección en firestore.rules.
export const puedeCorregirClasificacionUI = (rol: string | undefined) =>
  rol === 'gerencia_general' || rol === 'gerencia_administrativa' || rol === 'admin'

// ── Corte de avance de obra (07-nov-2026) ──
// Capturan los GESTORES (quien mide), EMITE GERENCIA (quien factura sobre
// él) — misma separación de definir y aprobar, por la misma razón.
export const puedeCapturarAvanceUI = (rol: string | undefined) =>
  puedeGestionarProyectosUI(rol)
export const puedeEmitirCorteUI = (rol: string | undefined) =>
  rol === 'gerencia_administrativa' || rol === 'admin'
// CRONOGRAMA DE OBRA (08-nov, C3): el plan lo emiten los GESTORES (área de
// proyectos — a diferencia del corte, que sustenta factura y emite
// gerencia). Espejo del prefijo CRN en la CF y de la regla de la
// subcolección cronogramas.
export const puedeEmitirCronogramaUI = (rol: string | undefined) =>
  puedeGestionarProyectosUI(rol)
