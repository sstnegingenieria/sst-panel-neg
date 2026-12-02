# Caso `065-00-L-CATAM-GRUAL-2026` — qué hizo el sistema

**Registro técnico.** Qué detectó, cuándo y con qué criterio el módulo de
Licitaciones sobre un proceso real. Este documento no trata de conductas ni de
responsabilidades: solo de lo que el sistema hizo, con la evidencia medida que
lo respalda y con lo que esa evidencia **no** prueba.

Fecha del registro: **2 de diciembre de 2026.**

---

## El encuadre

> **CATAM no es una falla del panel: es la validación del radar y la medida del
> costo de no tener el panel en servicio. El radar lo trajo 18 días antes; el
> proceso manual lo perdió.**

El módulo de Licitaciones **no ha sido entregado al área**. Está en
construcción, `sigp_licitaciones_enabled` controla su visibilidad en el sidebar,
y hasta la fecha solo se ha usado para pruebas. Que los documentos del radar
estén en `detectada` con `revisado_por: null` es el **estado esperado** de un
módulo que no está en servicio, no un hallazgo sobre nadie.

---

## La línea de tiempo, medida

| cuándo | qué |
|---|---|
| **13-nov-2026, 06:30** (Bogotá) | el radar **crea** el documento en `licitaciones` |
| 1-dic-2026, 14:00 (Bogotá) | `cronograma.cierre` del proceso |
| — | **18 días** entre lo uno y lo otro |

El documento sigue vivo y el radar lo **sigue refrescando**: su
`actualizado_en` avanza con cada corrida.

## La evidencia

Documento `licitaciones/secop_CO1_REQ_11325688_709dedc4`, leído el 2-dic-2026
con la llave de lectura:

| campo | valor |
|---|---|
| `numero_proceso` | `065-00-L-CATAM-GRUAL-2026` |
| `creado_por` | **`radar_secop`** |
| `creado_en` | `2026-11-13T11:30:08.133Z` |
| `radar.corrida` | `2026-11-13T11:30:08.133Z` |
| `radar.senal` | **`texto_coincide`** |
| `radar.terminos` | `MANTENIMIENTO ADECUACION` · `ADECUACION INFRAESTRUCTURA` · `INFRAESTRUCTURA FISICA` · `ADECUACION` · `INFRAESTRUCTURA` · `FISICA` |
| `entidad.nombre` | `COMANDO AEREO DE TRANSPORTE MILITAR` (NIT 800141639, Bogotá) |
| `modalidad` | `menor_cuantia` |
| `presupuesto_oficial` | `214.895.000` |
| `semaforo` | `rojo`, motivo único `MODALIDAD_SIN_HISTORIAL` |
| `semaforo_version` | **`v1.0`** |
| `semaforo_calculado_en` | `2026-11-13T11:30:08.133Z` |
| `estado` | `detectada` |
| `revisado_por` / `revisado_en` | `null` / `null` |
| `cronograma.cierre` | `2026-12-01T19:00:00Z` |
| `cronograma.manifestacion` / `cronograma.sorteo` | **`null` / `null`** |

### Qué prueba esta evidencia

- **La detección funcionó.** El léxico lo reconoció por texto, con seis
  términos, 18 días antes del cierre.
- **La clasificación funcionó**, en el sentido de que produjo un veredicto
  trazable con su criterio y su versión persistidos.
- `revisado_por: null` prueba que **no hubo ningún acto de triage en el panel**
  sobre este documento.

### Qué NO prueba

- **No prueba que nadie lo haya visto.** El panel no registra lecturas:
  `revisado_por` solo se escribe cuando alguien admite o descarta. "No aparece"
  es "nunca se actuó", no "nunca se vio".
- No dice nada sobre el proceso manual externo al panel, que es donde el
  proceso se siguió y se perdió.

---

## El semáforo: v1.0 contra v1.1

El documento se calculó con **v1.0** y **nunca se recalculó**. En la colección
al 2-dic: **501 documentos en v1.0 y 227 en v1.1**. El registro
`configuracion/semaforo_versiones` tiene `version_actual = v1.1`, y el código
`SEMAFORO_VERSION = 'v1.1'`.

**v1.1 lo habría puesto en ámbar.** Es determinista, por lectura de
`calcularSemaforo`: la rama roja exige
`modalidad !== 'minima_cuantia' && modalidad !== 'menor_cuantia'`, así que una
menor cuantía ya no entra; y `motivos.push('MENOR_CUANTIA')` garantiza al menos
un motivo, que da **`amarillo`**. La limitación MiPyme no suma: la entidad es de
Bogotá, territorio de NEG.

### Pero el rojo no lo escondió, y esto importa para no sacar la conclusión equivocada

La sección de la bandeja la deciden **el estado y la procedencia, no el
semáforo**:

```ts
if (l.estado === 'detectada' && esDelRadar(l)) return 'radar'
```

En rojo o en ámbar, el documento estaba en la **misma sección del radar**,
esperando triage. Lo que v1.1 habría cambiado es otra cosa:

1. `porteroPermite` deja de exigir un override manual para avanzarlo (solo
   bloquea en rojo).
2. Una vez admitido, **competiría por el cupo** de la semana en vez de quedar
   frenado (`compitePorCupo` excluye los rojos).
3. El texto que ve el usuario deja de decir que está fuera del perfil donde NEG
   suele ganar.

**Conclusión honesta: el retraso del acto 1c añade fricción, no ceguera.** No
explica el resultado. Lo que lo explica es que el módulo no está en servicio.
Decirlo al revés le daría al caso una causa que la evidencia no sostiene.

---

## El defecto del cronograma que este caso confirma

`cronograma.manifestacion` y `cronograma.sorteo` están en **`null`**. En menor
cuantía la secuencia real es
**publicación → límite de manifestación de interés → sorteo → presentación**, y
sin manifestar interés antes del límite no se puede presentar aunque la fecha de
oferta siga vigente.

La única fecha que el documento sí trae es `cierre` = 1-dic, y para menor
cuantía **esa no es "hasta cuándo se puede"**. Un radar que muestre `cierre`
como plazo disponible presenta como alcanzables procesos que ya no lo son.

---

## Lo que este caso sube de prioridad

1. **Poner el módulo en servicio** — `sigp_licitaciones_enabled`. Sin eso, nada
   de lo demás se ve.
2. **El acto 1c** (recálculo del semáforo a v1.1): 501 documentos siguen en el
   criterio viejo.
3. **Las fechas de menor cuantía** en el cronograma, y los avisos que deben
   generar.
4. **Un mecanismo que obligue a decidir.** Hoy un proceso puede quedarse en
   `detectada` indefinidamente sin que nadie se entere. Dimensionado —sin
   construir— en el hilo de la sesión: contador de procesos sin revisar en el
   sidebar (el patrón del badge, ya construido tres veces), aviso de
   precalificado con el cierre encima, y el corte de "precalificado" como punto
   sin retorno silencioso. Nota de diseño: la máquina de estados **ya admite ese
   corte** —`manifestada → descartada` es legal y exige motivo— así que lo que
   falta no es un estado, es la obligación.
