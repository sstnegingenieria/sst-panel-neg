export const URL_BUSCADOR =
  'https://community.secop.gov.co/Public/Tendering/ContractNoticeManagement/Index?currentLanguage=es-CO&Page=login&Country=CO&SkinName=CCE';

export const urlFicha = (idSecop) =>
  `https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=${idSecop}&isFromPublicArea=True`;

export const URL_PANEL = 'https://sst-panel-neg.vercel.app/';
export const PATRON_PANEL = 'https://sst-panel-neg.vercel.app/*';

// Campos del formulario del buscador (medidos en vivo).
export const CAMPOS = Object.freeze({
  descripcion: 'txtDescription',
  publicacionDesde: 'dtmbPublishDateFrom_txt',
  publicacionHasta: 'dtmbPublishDateTo_txt', // solo en el turno del hueco
  // Se llena con la fecha de hoy: deja por fuera lo que sale con «-», que es
  // como se publica un contrato ya hecho.
  ofertasDesde: 'dtmbTendersDeadlineFrom_txt',
  tipoProceso: 'selProcedureType', // NO usar: ver MODALIDADES_RADAR
  region: 'txtRegion', // sin uso por ahora
  estado: 'selRequestStatus',
  botonBuscar: 'btnSearchButton',
});

// Existen en la página, sin uso todavía.
export const CAMPOS_RESERVADOS = Object.freeze({
  numeroProceso: 'txtReference',
  ofertasHasta: 'dtmbTendersDeadlineTo_txt',
  aperturaDesde: 'dtmbOpenDateFrom_txt',
  aperturaHasta: 'dtmbOpenDateTo_txt',
  categoriaTexto: 'txtMainCategoryText',
  categoriaOculta: 'hdnMainCategoryHidden', // código UNSPSC
});

export const ESTADO_PUBLICADO = '50';

// NO se usan en la búsqueda: selProcedureType es de selección única, así que
// filtrar por modalidad multiplicaría las búsquedas por cuatro y rompe el
// límite de bajo volumen. La modalidad la resuelve el panel.
export const MODALIDADES_RADAR = Object.freeze([
  'CCE-10-Minima_Cuantia',
  'CCE-06-Seleccion_Abreviada_Menor_Cuantia',
  'CCE-18-Seleccion_Abreviada_Menor_Cuantia_Sin_Manifestacion_Interes',
  'CCE-15-Procedimiento_Publicidad_with_ProposalsPhase',
]);

// Valores por defecto; el panel puede entregar otra lista (editable solo por gerencia).
export const PALABRAS_FIJAS = Object.freeze([
  'mantenimiento', 'mejoramiento', 'construcción', 'infraestructura',
  'obra', 'adecuaci', 'eléctric', 'impermeabiliza',
]);
export const PALABRAS_ROTATIVAS = Object.freeze([
  'torre', 'telecomunicaciones', 'pararrayos', 'puesta a tierra',
  'línea de vida', 'andenes', 'cubierta', 'interventoría',
]);
export const ROTATIVAS_POR_TURNO = 2;

// Ventana del primer turno, cuando todavía no hay un turno confirmado.
export const DIAS_PRIMER_TURNO = 2;
// Mientras quede algo atrasado, el segundo turno del día le deja como mucho 6 de
// sus 10 búsquedas: las otras son siempre de lo publicado ahora.
export const MAX_HUECO_POR_TURNO = 6;
// Lo más atrás que se acepta empezar a cubrir al encender.
export const MAX_DIAS_ATRASO = 30;

// Captcha: la extensión solo espera a la persona. Al tercero del mismo turno,
// SECOP está pidiendo parar.
export const MAX_CAPTCHAS_TURNO = 3;
export const ESPERA_TRAS_CAPTCHA_MS = 10000;
export const MAX_ESPERA_CAPTCHA_MS = 15 * 60 * 1000;

export const TIPOS = Object.freeze({
  LOTE: 'NEG_SABUESO_LOTE_V1',
  PANEL_LISTO: 'NEG_SABUESO_PANEL_LISTO_V1',
  ACUSE: 'NEG_SABUESO_ACUSE_V1',
  CONFIG: 'NEG_SABUESO_CONFIG_V1',
  PEDIR_FICHAS: 'NEG_SABUESO_PEDIR_FICHAS_V1',
  FICHAS: 'NEG_SABUESO_FICHAS_V1',
  GUARDADO: 'NEG_SABUESO_GUARDADO_V1',
});
