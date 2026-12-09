# Diseño de la obligación de cierre cercano — punto 6 de la entrega

> **ESTO ES DISEÑO. NO HAY CÓDIGO ESCRITO.**
> El punto 6 de `docs/criterios-entrega-licitaciones.md` pide pausa y OK antes
> de construir. Este documento es lo que se pausa a revisar.
>
> Lo que ya está decidido por Giovanny (3-dic-2026) y no se discute acá:
> **a 3 días hábiles del cierre se avisa a `gerencia_general` y `admin`; a 1 día
> hábil escala a `gerencia_administrativa`; los destinatarios se resuelven por
> ROL, no por UID.**

---

## 0 · El problema en una línea

El área no tiene cómo saber cuántos procesos dejó pasar, porque **un proceso que
nadie movió no deja registro de no haberse movido**. Eso es lo que impidió
contar las manifestadas que nunca llegaron a presentada
(`docs/lo-que-el-registro-no-sabe.md`): el silencio no es un dato.

La obligación hace dos cosas, y la segunda importa tanto como la primera:

1. **Avisa** antes de que el plazo se cierre.
2. **Deja escrito el no-movimiento** cuando el plazo se cierra igual. A partir de
   ahí la cifra existe, y el año que viene se puede medir.

---

## 1 · Qué se vigila — y por qué no puede ser `manifestada`

El punto se llama «obligación en `manifestada`», pero colgar la vigilancia de
ese estado la rompe en el caso que la motivó: **CATAM se quedó en `detectada`
aunque NEG sí había manifestado** — la manifestación ocurrió por fuera del
panel y el estado nunca se movió.

El conjunto vigilado se **deriva**, no se escribe como segunda lista (si mañana
nace un estado nuevo, entra o sale solo):

```ts
// src/utils/sigp/obligacionCierre.ts  (nuevo, puro)
export const ESTADOS_VIGILADOS: EstadoLicitacion[] =
  ESTADOS_LICITACION.filter((e) => esLicitacionActiva(e) && e !== 'presentada')
// → detectada · en_evaluacion · en_preparacion · manifestada
```

Qué queda fuera, y por qué:

| Fuera | Razón |
|---|---|
| `presentada` | ya se presentó: el aviso no tiene nada que pedir |
| `descartada` | hay una decisión con nombre y motivo; avisar sería desautorizarla |
| `adjudicada`, `perdida`, `rechazada`, `revocada`, `desierta` | terminales duros |

`esLicitacionActiva` ya existe y `ESTADOS_INACTIVOS` ya incluye `descartada`
(invariante 2). No se inventa criterio nuevo.

---

## 2 · Días hábiles con festivos colombianos — de dónde sale el calendario

**Sale de `src/utils/sigp/calendarioColombia.ts`, que ya existe** (8-nov-2026,
para el cronograma de obra).

**No es una tabla de festivos.** Los 18 festivos se **calculan** por la Ley 51
de 1983 (Ley Emiliani): 6 fijos, Jueves y Viernes Santo relativos a Pascua, 7
trasladables al lunes siguiente y 3 derivados de Pascua también trasladables.
Pascua sale del cómputo de Meeus/Butcher. Todo opera sobre `'YYYY-MM-DD'` en
UTC, sin `Date` locales.

### Cómo se mantiene

| Caso | Mantenimiento |
|---|---|
| **Año nuevo** (2027, 2030, 2040…) | **Ninguno.** `festivosDe(anio)` los calcula. Esa fue la decisión explícita de Giovanny al escribir el archivo: *un festivo hardcodeado se vence solo y nadie se entera hasta que el cronograma de enero sale mal.* |
| **El Congreso cambia la ley de festivos** | Cambian las constantes `FIJOS` / `TRASLADABLES` del archivo, por PR. Es el único mantenimiento previsible y es un evento de años. |
| **Un día no laborable que no es festivo de ley** (paro, puente administrativo de la entidad) | **No se modela.** El calendario es el legal. Si alguna vez importa, se declara como un dato nuevo; no se mete a mano en el archivo. |

### Pero hay DOS cosas que corregir, y son del alcance de este punto

**(a) El sábado.** `calendarioColombia.ts` trae `JORNADA = { habil: 1,
sabado: 0.5, domingo: 0, festivo: 0 }` — el modelo del cronograma del SENA,
donde el sábado es media jornada. **Para un plazo de licitación el sábado NO es
día hábil.** La obligación usa el calendario pero NO usa `JORNADA`:

```ts
const esDiaHabilLicitacion = (iso: string, festivos: Set<string>): boolean => {
  const d = diaSemanaDe(iso)          // 0 = domingo … 6 = sábado
  return d >= 1 && d <= 5 && !festivos.has(iso)
}
```

**(b) `diasHabilesEntre` de `ventanaLicitacion.ts` NO conoce festivos.** Su
propio comentario lo declara como *sesgo permisivo* y el calendario lo anota
como **deuda conocida**: una semana con festivo se ve más holgada de lo que es.

> **La obligación no puede usar esa función.** Un aviso con sesgo permisivo es
> un aviso que llega tarde — y llegar tarde es exactamente la falla que este
> punto existe para cerrar. La obligación trae su propio
> `diasHabilesLicitacion()` sobre `calendarioColombia`.

Y como `functions-radar` ya empaqueta TypeScript de `src/` con esbuild, el
calendario se importa tal cual: **un solo criterio, no dos copias.**

**Tarea aparte que esto destapa (no se hace acá):** migrar `evaluarVentana` al
mismo calendario, para que el chip de la ventana útil y el aviso cuenten igual.
Hoy pueden discrepar en una semana con festivo, y dos números distintos para lo
mismo es peor que un número con sesgo declarado.

---

## 3 · La hora de cierre viene truncada a medianoche — la lectura conservadora

Verificado en el dato: SECOP publica `fecha_de_recepcion_de` como fecha flotante
`'2026-10-02T00:00:00.000'` y `fechaSecopAIso` la interpreta como hora civil de
Colombia → `'2026-10-02T05:00:00.000Z'`. Es decir: **el instante guardado es la
medianoche del día de cierre.** La hora real (típicamente la tarde) **no está en
la fuente.**

### La lectura conservadora, explícita

> **El día de cierre se cuenta como NO disponible.** Si la medianoche fuera
> literal, el proceso cerró antes de que el día empezara.

```
días_hábiles_útiles = días hábiles en el intervalo [hoy , fecha_de_cierre)
                      ── hoy incluido (el aviso sale en la mañana)
                      ── el día de cierre EXCLUIDO (hora desconocida)
```

Equivocarse hacia «queda menos tiempo» cuesta un aviso de más. Equivocarse hacia
«queda más tiempo» cuesta el proceso. **La asimetría manda**, igual que en
`estaEnriquecida`.

### Y se DECLARA en el aviso, no solo en el código

Todo aviso lleva, literal:

> *La hora de cierre no se conoce: el portal publica solo la fecha. Este aviso
> asume lo más temprano posible del día de cierre. **Confirmar la hora en el
> portal antes de confiar en el plazo.***

### Procesos sin fecha de cierre

`cronograma.cierre === null` existe y es un caso declarado en la UI
(`ORIGEN_FECHA_LABEL`, el banner «el origen no trae ninguna fecha»). **No se les
puede avisar por fecha.** No quedan en silencio: salen en un contador propio y
visible — *«N procesos vigilados sin fecha de cierre: a estos la obligación no
los puede avisar»* — con la misma filosofía de `avisoDeCola`: lo que queda por
fuera no queda callado.

---

## 4 · Los umbrales, y qué se dispara exactamente

| Nivel | Condición | Destinatarios (por ROL) | Cadencia |
|---|---|---|---|
| **T3** | `útiles <= 3` | `gerencia_general` + `admin` | **una vez** |
| **T1** | `útiles <= 1` | `gerencia_general` + `admin` + `gerencia_administrativa` | **cada día hábil**, hasta que el proceso salga del conjunto vigilado |
| **T0** | el cierre ya pasó y el proceso sigue vigilado | los tres roles | **una vez**, y queda escrito |

Tres decisiones que conviene leer despacio:

**(a) `útiles <= 3`, no `útiles == 3`.** Con `==` un festivo o una corrida que no
pudo correr salta el umbral y el aviso **nunca** sale. Con `<=` más
idempotencia por nivel, el aviso sale tarde pero sale.

**(b) T1 se repite todos los días hábiles.** Es el mecanismo real del *«no se
apaga con visto»*: un aviso de un solo disparo se apaga por inacción, que es
justo lo que se quiere impedir.

**(c) T0 es el que crea la cifra que hoy no existe.** Cuando el cierre pasa sin
movimiento, se escribe el no-movimiento. Eso convierte «no sabemos cuántos
dejamos pasar» en un conteo con denominador — el argumento de la entrega.

### Resolución de destinatarios

Consulta a `users` por `rol` (los roles ya están en `users.rol`) filtrando
`estado == 'activo'`. **Nunca un UID en el código.** La prueba de que esto
funciona es la del punto 6: cambiar la persona del rol y verificar que el aviso
sigue llegando sin tocar nada.

**Si un rol no tiene ningún usuario activo**, el aviso de ese rol **no se pierde
en silencio**: se registra como `destinatarios_faltantes: ['gerencia_general']`
y se avisa a `admin`. Si tampoco hay `admin` activo, queda escrito en la corrida
y en la proyección (§6). *Un canal roto tiene que verse roto.*

---

## 5 · Qué apaga el aviso — y qué no

**Se apaga solo con un movimiento con nombre.** Y no hace falta inventar nada:
la condición es que el proceso **salga del conjunto vigilado**, y el modelo ya
obliga a que eso tenga nombre:

| Movimiento | Lo que el modelo ya exige | Dónde |
|---|---|---|
| **Presentar** | `estado → presentada`, transición válida, `actualizado_por == uid` real | `TRANSICIONES_LICITACION` + regla de `licitaciones` |
| **Descartar** | `estado → descartada` **con `motivo_descarte` del vocabulario cerrado** (invariante 1) y `actualizado_por == uid` real | invariante 1 + `ModalDescartar` + regla |

```ts
const sigueVigilado = (l: Licitacion): boolean =>
  ESTADOS_VIGILADOS.includes(l.estado)
```

**Derivado del estado, no una bandera aparte** — el mismo patrón de
`esLicitacionActiva`. Una bandera «aviso atendido» sería exactamente la casilla
de «visto» que Giovanny prohibió: alguien la marca, nadie presenta, y el sistema
dice que todo está bien.

**`leido: true` en la notificación NO apaga nada.** Marcar leído sirve para
medir lectura (§7); no cambia la obligación. Si el proceso sigue vigilado y
`útiles <= 1`, mañana vuelve a sonar.

---

## 6 · Dónde se escribe

### 6.1 · El aviso: en `notificaciones`, la colección que ya existe

Un documento **por destinatario** (la colección está modelada así:
`user_id` + `leido`). Forma propuesta, reusando los campos que ya tiene:

```js
{
  user_id: '<uid del destinatario>',   // ya existe
  tipo: 'licitacion_cierre',           // nuevo valor del campo que ya existe
  titulo: '⏳ Cierra en 1 día hábil · LIC-2026-0007',
  mensaje: '<entidad> · <objeto corto> · cierra el 2026-12-11. '
         + 'Estado actual: en preparación. '
         + 'La hora de cierre no se conoce: el portal publica solo la fecha…',
  leido: false,                        // ya existe
  fecha: Timestamp.now(),              // ya existe
  // ── campos nuevos, aditivos ──
  licitacion_id: '<id>',
  nivel: 'T3' | 'T1' | 'T0',
  dias_habiles_utiles: 1,
  ruta: '/sigp/licitaciones?id=<id>',  // para que el clic lleve al proceso
}
```

**Compatibilidad con la app Flutter:** la app lee `notificaciones` filtrando por
`user_id`, y los destinatarios de la obligación son roles **de panel**
(`gerencia_general`, `admin`, `gerencia_administrativa`) — **ningún `tecnico`**.
Un `tipo` nuevo en documentos que la app nunca consulta no la toca. **Aun así
hay que verificarlo contra `neg_sst_app` antes de construir: la app no se
modifica y no se arriesga.** Si la app hiciera algo con `tipo` desconocido, la
alternativa es una colección propia.

### 6.2 · El estado de la obligación: proyección `avisos_licitacion/{licitacionId}`

**Por qué no en el documento de la licitación.** Escribir ahí movería
`fecha_actualizacion` y `actualizado_por` en cada corrida: el proceso parecería
«movido» todos los días sin que nadie lo moviera — ruido justo en el campo que
dice si alguien lo atendió. Y toca un documento con invariantes duras (6 y 7).

**Por qué una proyección.** Es el patrón que este repo ya usó dos veces
(`verificaciones_sst`, `compras_proyecto`): **un solo escritor server-side**,
recálculo idempotente, nada que un cliente pueda corromper.

```js
avisos_licitacion/{licitacionId} = {
  licitacion_id, consecutivo, numero_proceso, entidad_nombre, estado,
  cierre: Timestamp | null,
  dias_habiles_utiles: 2 | null,
  niveles: {
    T3: { enviado_en, destinatarios: ['uid…'], roles: ['…'], notificacion_ids: ['…'] },
    T1: { enviado_en, veces: 3, ultimo_en, … },
    T0: { enviado_en, … },
  },
  destinatarios_faltantes: [],
  cerrado_sin_movimiento: false,   // lo escribe T0 — la cifra que hoy no existe
  actualizado_en,
}
```

Reglas propuestas: `read` para `gestionaLicitaciones()` **más** los tres roles
destinatarios; **`create/update/delete: if false`** — solo la función con Admin
SDK. Sin datos económicos (misma línea dura que `verificaciones_sst`).

> ⚠ **Esto es colección nueva + regla nueva: requiere el OK explícito de
> Giovanny** (CLAUDE.md, restricción absoluta). Alternativa más barata si el OK
> no llega: guardar `niveles` como un campo de la licitación y aceptar el ruido
> en `fecha_actualizacion`. **Recomendación: la proyección.**

### 6.3 · Quién corre — y la decisión que hay que tomar

Para que un aviso suene **sin que nadie abra el panel** hace falta algo
programado. Si se engancha a la carga del panel, el aviso no llega justo el día
en que nadie entró — el modo de falla de CATAM, reconstruido.

**Recomendación: colgarlo de la corrida que ya existe.** `functions-radar` ya
tiene `ingerirRadarSecopManana` (06:30 L–V, Bogotá). La obligación corre como
paso final de esa corrida: sin scheduler nuevo, con los datos recién ingeridos,
una sola vez al día y en la mañana.

```
06:30 L–V Bogotá → ingesta del radar → ¿hoy es hábil? (festivos) → obligación
```

**El `L–V` del scheduler no conoce festivos.** La obligación verifica el
calendario y, si hoy es festivo, **no envía nada y lo registra**. Como los
umbrales son `<=` y T1 se repite, nada se pierde por un día saltado.

| | |
|---|---|
| **Decisión que requiere OK** | desplegar funciones (CLAUDE.md: aprobación explícita, sin excepciones) |
| **Alternativa sin deploy de funciones** | evaluar en el cliente al abrir el panel. **Funciona, y falla el día que importa.** No se recomienda. |

---

## 7 · Cómo se verifica que alguien lo LEE

> *Un aviso que nadie abre no avisa.* La pregunta es correcta y hoy la respuesta
> es incómoda.

### 7.1 · El hallazgo: hoy el panel NO lee `notificaciones`

Verificado en el código:

- **`notificaciones` solo la escribe `src/pages/ObraRegistros.tsx`**, para
  técnicos de la app móvil.
- **`NotificacionesContext.tsx` NO lee `notificaciones`.** El badge del sidebar
  cuenta formularios sin revisar y técnicos pendientes, y **solo se suscribe
  para los roles `sst` y `admin`**.
- `gerencia_general` y `gerencia_administrativa` **no tienen hoy ninguna
  superficie que muestre una notificación.**

> **Conclusión: escribir en `notificaciones` y no construir la bandeja produce
> un aviso perfectamente auditable que nadie va a ver.** La obligación no está
> hecha sin la bandeja. Esto es parte del punto 6, no un extra.

### 7.2 · Lo mínimo que hay que construir para que se pueda leer

1. **Campana en el `Header`** con contador, para los roles destinatarios:
   `onSnapshot` sobre `notificaciones` donde `user_id == uid` y `leido == false`
   (consulta de un solo campo compuesto por igualdad + igualdad; si pidiera
   índice compuesto, se filtra en cliente — la regla de la casa es evitarlos).
2. **Lista desplegable** con los avisos, el clic navega a `ruta`.
3. **Marcar leído al abrir**, escribiendo `leido: true` **y `leido_en`** (campo
   nuevo: sin el cuándo, no hay métrica de latencia). La regla actual de
   `notificaciones` ya permite al dueño actualizar su documento — **no hace
   falta cambiarla**.

### 7.3 · Los dos indicadores, y van juntos

Siguiendo la regla de la casa de `criterios-entrega-licitaciones.md`
(*«presentados y ganados siempre juntos»*), la lectura **no se reporta sola**:

| Indicador | Definición | Para qué sirve |
|---|---|---|
| **Avisos abiertos** | avisos con `leido_en` ≠ null / avisos enviados | dice si el canal llega |
| **Avisos que terminaron en movimiento** | procesos avisados que salieron del conjunto vigilado (presentados o descartados con motivo) **antes del cierre** / procesos avisados | dice si el aviso **sirve** |
| *(derivado)* **Mediana de horas hasta la primera apertura** | sobre los abiertos | dice si llega a tiempo |

Reportar solo el primero premiaría un aviso que se abre y se ignora. Reportar
solo el segundo no distinguiría *«no lo leyó»* de *«lo leyó y decidió no
presentar»* — y esas dos cosas se arreglan distinto.

El denominador **siempre al lado**, y los procesos **sin fecha de cierre** fuera
de los dos indicadores, contados aparte: no se les pudo avisar, así que no
pueden entrar a una tasa de respuesta.

### 7.4 · La condición de revisión, con fecha

Igual que la fusión de `RUIDO_LEXICO` / `FUERA_DE_ALCANCE` a los tres meses:

> **Si a las 6 semanas de encendida la obligación, la tasa de avisos abiertos
> está por debajo del 50 %, el problema no es el aviso: es el canal.** La
> respuesta entonces NO es mandar más avisos — es llevarlos a donde el área
> efectivamente mira (correo, o lo que diga el área). Se mide con el número, no
> con impresiones, y se revisa en esa fecha.

---

## 8 · Lo que NO hace este diseño

- **No bloquea nada.** Filosofía «marcar, no bloquear», la misma del validador
  de horario. El aviso no impide trabajar ni fuerza una transición.
- **No decide si presentarse.** Dice que el plazo se está cerrando.
- **No corrige la hora de cierre.** No está en la fuente; se declara que no se
  conoce (y el raspador de cronograma, que sí la traería, está **fuera de la
  entrega**).
- **No toca la app Flutter.**
- **No cambia `evaluarVentana`.** Queda anotada la tarea de unificar el conteo
  de días hábiles.

---

## 9 · Decisiones que necesitan el OK de Giovanny antes de construir

| # | Decisión | Recomendación |
|---|---|---|
| 1 | **Colección nueva `avisos_licitacion` + su regla** | **Sí.** Patrón ya usado dos veces; evita el ruido en `fecha_actualizacion` |
| 2 | **Deploy de función programada** (paso final de la corrida de 06:30) | **Sí.** Sin algo programado, el aviso falla el día en que nadie abre el panel |
| 3 | **Construir la campana de notificaciones en el panel** | **Sí, es parte del punto 6.** Sin ella el aviso no se puede leer |
| 4 | **T1 repite cada día hábil** | **Sí.** Es lo que impide que se apague por inacción |
| 5 | **Nivel T0** (el cierre pasó sin movimiento) | **Sí.** Es la cifra que hoy no existe |
| 6 | **`tipo: 'licitacion_cierre'` en `notificaciones`** vs. colección propia | Reusar `notificaciones` **tras verificar contra `neg_sst_app`** que un `tipo` desconocido no la afecta |
| 7 | ¿Un recordatorio extra **el mismo día del cierre**? | Opcional. T1 ya cubre `útiles ∈ {1, 0}`; un «hoy cierra, hora desconocida» sería un cuarto nivel |

---

## 10 · Cómo se verificará que el punto 6 está hecho

Lo que ya fija `criterios-entrega-licitaciones.md`, aterrizado:

1. **Proceso de prueba en el emulador que cruza el umbral** y genera el aviso —
   con un proceso en **`detectada`** (el caso CATAM), no en `manifestada`.
2. **El aviso no se apaga con «visto»**: marcar `leido: true`, correr otra vez,
   y ver que vuelve a sonar. Después presentar, correr, y ver que calla.
3. **Descartar con motivo y autor también lo apaga**; descartar sin motivo es
   imposible por invariante 1 — se prueba que el intento falla.
4. **Destinatario por rol**: cambiar la persona que tiene `gerencia_general` y
   ver que el aviso llega a la nueva **sin tocar el aviso**.
5. **Festivo**: correr la obligación con un festivo calculado por
   `calendarioColombia` dentro de la ventana y verificar que el umbral se cruza
   un día **antes** que con el conteo L–V pelado de `diasHabilesEntre`.
6. **Sin fecha de cierre**: el proceso no genera aviso **y aparece en el
   contador declarado**.
7. **Rol sin usuario activo**: el aviso no se pierde — queda
   `destinatarios_faltantes` y le llega a `admin`.
8. **Lectura**: la campana marca `leido_en`, y los dos indicadores de §7.3 se
   calculan con su denominador.
