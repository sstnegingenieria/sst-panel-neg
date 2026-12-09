# Caso `065-00-L-CATAM-GRUAL-2026` — qué hizo el sistema

**Registro técnico.** Qué detectó, cuándo y con qué criterio el módulo de
Licitaciones sobre un proceso real. Este documento no trata de conductas ni de
responsabilidades: solo de lo que el sistema hizo, con la evidencia medida que
lo respalda y con lo que esa evidencia **no** prueba.

Fecha del registro: **2 de diciembre de 2026.**

---

## El encuadre

> **CATAM es la validación del radar y una fotografía de cómo se gestionan las
> licitaciones hoy, sin panel. El radar lo trajo 18 días antes del cierre; el
> trabajo manual, por fuera del panel, no dejó registro de su desenlace.**

**Esto es línea base, no reproche.** El área mostró su operación real para que
se midiera el punto de partida. No hay en este documento ninguna cifra
presentada como costo imputable a nadie, y no debe haberla en los que se
deriven de él. Lo que se mide acá es qué puede y qué no puede saber de sí
mismo un proceso que vive en hojas de cálculo y correos.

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
- No dice nada sobre el trabajo manual externo al panel, que es donde el
  proceso se siguió. Del desenlace de ese trabajo **no hay registro aquí**, y
  no tenerlo no es prueba de nada: es justamente lo que un registro en hojas de
  cálculo no conserva.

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

---

## Y por qué este caso NO se convierte en una cifra

Se intentó. La pregunta era buena: si en el registro del área hubiera muchos
procesos que llegaron a un estado intermedio y dejaron pasar su plazo sin
desenlace, el caso dejaría de ser un ejemplo y pasaría a ser **la medida de lo
que hoy no se sabe** — que es un argumento mucho mejor que una anécdota.

Se midió sobre los **372 migrados** y sobre todo el histórico disponible
(2022, 2024, 2025, 2026). **El número no existe.**

- `manifestada` en los migrados no significa lo que parece: es un cubo de dos
  mitades opuestas (8 que sí manifestaron y esperaban el sorteo, 8 cuya acción
  pendiente anotada era todavía *manifestar*).
- «Presentado» son **seis** estados, no uno: la relación real no es 16 contra 4,
  es **16 contra 75**.
- Y lo que cierra el asunto: **los archivos se recibieron el 21-ago-2026 y esas
  16 filas cierran entre el 24-ago y el 11-sep.** Cerraban después de la foto.
  Ninguna podía tener desenlace anotado. El corte que dentro de la hoja separa
  «resuelto» de «sin resolver» no es una conducta: es la fecha del archivo. Las
  164 filas de 2025 están completamente resueltas.

Procesos que dejaron pasar su plazo sin desenlace registrado: **0 de 372.**

> **Queda anotado para que no vuelva como pendiente fantasma: la cifra se buscó,
> se midió y no está. Volver a intentarlo con estos mismos archivos dará el
> mismo cero.** Lo que haría falta es un corte del registro posterior a
> septiembre de 2026 — dato del área, que se pide, no se raspa — o el módulo en
> servicio, donde la pregunta es una consulta trivial.

La medición completa, con su script reproducible y sin credenciales, está en
`docs/lo-que-el-registro-no-sabe.md` (llega en el PR #298; no está en `main`
todavía).
