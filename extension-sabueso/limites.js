// LÍMITES DE VOLUMEN — NO SUBIR SIN AUTORIZACIÓN.
//
// Los términos de uso de SECOP II (capítulo XIV) bloquean POR DIRECCIÓN IP las
// consultas masivas no humanas. Un bloqueo dejaría a la oficina de NEG sin
// SECOP para ofertar. Esta extensión hace pocas búsquedas, una a la vez, a la
// vista de la persona, y no reintenta nunca sola.
export const LIMITES = Object.freeze({
  MAX_TURNOS_DIA: 2,
  MAX_PALABRAS_TURNO: 10, // 8 fijas + hasta 2 rotativas
  MAX_VER_MAS_POR_PALABRA: 4, // tope de 25 filas por palabra
  MAX_FICHAS_TURNO: 8,
  PAUSA_ENTRE_BUSQUEDAS_MS: 4000,
  PAUSA_ENTRE_FICHAS_MS: 5000,
  ESPERA_RESULTADOS_MS: 3500,
  MAX_ESPERA_RESULTADOS_MS: 15000,
});
