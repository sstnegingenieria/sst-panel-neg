# Diseño del raspador · MODO ENRIQUECIMIENTO

*Diseñado el 2 de diciembre de 2026. **Esto no es una implementación, no se
construye y no se despliega hasta que tenga OK.** Es el modo que la medición de
identidad dejó sin riesgo: el que sigue la dirección que el propio conjunto
abierto publica.*

Sustituye la arquitectura de §1 y §2 de `docs/diseno-raspador-portal.md`
**solo para este modo**: ese documento diseñó un raspador que **busca** en el
portal, y por eso necesitaba a Karen resolviendo una verificación a las 7:00. El
enriquecimiento no busca. Todo lo demás de ese documento —R0, el sub-documento
de procedencia, el arbitraje de conflictos, la huella de estructura, el criterio
de corte— sigue vigente y **no se repite acá**.

> ### ⚠ De qué documentos depende este, y dónde están hoy
>
> Tres de los documentos que se citan acá **todavía no están en `main`**: viven
> en PRs abiertos. Se citan por la ruta que van a tener, pero hasta que se
> mergeen **los enlaces no resuelven**, y este diseño está incompleto sin el
> primero de los tres.
>
> | ruta citada | PR | qué aporta acá |
> |---|---|---|
> | `docs/diseno-raspador-portal.md` | **#284** | R0, procedencia, arbitraje de conflictos, huella de estructura, criterio de corte, la decisión de leer sin sesión |
> | `docs/ventana-util-radar.md` | **#283** | la medición de lo que compra (§2) |
> | `docs/terminos-secop-acceso-automatizado.md` | **#280** | los términos, el reCAPTCHA de la entrada, el tope como invariante (§7.1) |
>
> **Orden de mergeo que esto implica: #280, #283 y #284 antes que este.** Si
> alguno se mata en vez de mergearse, lo que aporta hay que traerlo acá o este
> documento queda con un hueco.

---

## 1 · La definición, y es una restricción antes que una capacidad

> **El raspador solo abre páginas de detalle a las que llega siguiendo
> `urlproceso.url` de una fila que el radar ya ingirió.
> Nunca busca. Nunca descubre. Nunca acuña identidad.**

De ahí sale todo lo demás, y por eso la definición es lo primero.

**Por qué no tiene problema de identidad.** El conjunto abierto publica él mismo
la dirección del detalle, con el mismo `noticeUID` que abriría el raspador —
medido: 0 nulos en 203.662 filas, 98,28 % con `CO1.NTC.`, 2 colisiones en
200.146 llaves (`docs/llave-identidad-licitaciones.md` §0). Lo capturado se
escribe colgando de un documento cuyo `id_del_portafolio` **ya se conoce**. No es
que la identidad se resuelva bien: **no hay identidad que resolver.** La
duplicación no se evita con una regla, es estructuralmente imposible.

**Consecuencia directa:** este modo **no necesita** la llave compuesta, ni
reconciliador, ni emparejamiento reversible, ni el aviso promovible. Esas cuatro
piezas son del modo descubrimiento, que queda detrás del umbral de
`docs/tamano-dataset-serie-diaria.md` §4-bis.

---

## 2 · Qué compra — y qué NO compra, que es la parte que se suele vender de más

**Compra**, y está medido en `docs/ventana-util-radar.md` §8:

| | |
|---|---|
| el **calendario competitivo completo** | 21 fechas del cronograma, verbatim, incluida `Plazo para manifestación de Interés` |
| la **hora exacta** | el conjunto abierto trae el día; el portal trae `24/11/2026 5:00:00 PM` |
| la **categoría UNSPSC** del **26,2 %** | las filas que el conjunto deja en `UNSPECIFIED` |

**NO compra los dos días de latencia.** Hay que decirlo con claridad porque es
la mitad del valor que se le atribuyó al raspador en su primera versión: este
modo **solo abre lo que el conjunto abierto ya trajo**, así que **hereda su
retraso completo**. Los dos días los compraría únicamente el modo
descubrimiento.

**Y es ciego exactamente donde el conjunto es ciego.** Un proceso que nunca sube
a datos abiertos no tiene fila, no tiene `urlproceso.url`, y este raspador no lo
va a ver nunca. Ese hueco dejó de ser teórico el 2-dic (−341.848 filas), y está
cubierto por el umbral, no por este diseño.

---

## 3 · La cola: qué se abre, en qué orden, y qué no se abre

El modo no abre «lo nuevo»: abre **lo que le falta cronograma y todavía sirve de
algo**. La cola se construye de Firestore, **no del portal**:

1. **candidatas**: licitaciones del radar que **pasaron el léxico** (las que
   Karen trabajaría) y cuyo `fuentes/portal` **no existe o es más viejo que su
   última ingesta**;
2. **vivas**: descartando las que ya no tienen desenlace posible — abrir el
   detalle de un proceso cerrado gasta una apertura del tope en un dato que no
   cambia nada;
3. **ordenadas por urgencia**: primero las que podrían cerrar antes, porque si
   el tope corta, que corte por lo menos informado;
4. **cortadas en el tope** (§4).

**Lo que nunca entra a la cola:** nada que venga de una lista del portal, de una
búsqueda, de un enlace leído en una página, ni de un identificador construido
por nosotros. La cola se arma **solo** con `urlproceso.url` tal como lo trae la
fila ingerida — sin recomponer la URL a partir de partes, sin cambiarle
parámetros, sin seguir redirecciones a otro dominio.

---

## 3-bis · Lo que queda por fuera del tope NO queda callado

Un tope que recorta en silencio no es un tope: es una pérdida con otro nombre.
Cada candidata que no se abre **sale con estado declarado y frase derivada del
dato**, en uno de tres cubos, y la suma de los tres es exactamente el conjunto
de candidatas — ninguna se evapora (fijado por test).

| estado | qué significa | se ve como |
|---|---|---|
| `en_cola` | entra en esta corrida | «en cola para enriquecer (cierra el 2026-12-11)» |
| `pendiente_tope` | quedó por fuera del tope | «pendiente de enriquecer, tope del día alcanzado (cierra el …)» |
| `sin_url` | la fila ingerida no trajo `urlproceso.url` | «sin dirección de detalle en la fuente: no se puede enriquecer» |
| `enriquecido` | ya tiene captura fechada con cronograma | no vuelve a la cola |

**Prioridad: el cierre más cercano primero.** Las que no tienen fecha de cierre
van **al final** — no porque importen menos, sino porque sin fecha no se puede
afirmar que sean urgentes, y adelantarlas desplazaría a una que sí lo es.
Desempate por `id`, para que dos corridas con los mismos datos produzcan el
mismo orden.

**El aviso de pantalla** (`avisoDeCola`) se deriva del dato, como
`avisoDeCobertura`: dice cuántas quedaron, con qué tope, y cuándo cierra la
primera de la fila. Devuelve `null` cuando no hay nada que declarar — lo normal
no se anuncia.

### La invariante que fija el test más importante

> **Un documento no enriquecido nunca se ve como enriquecido.**

`estaEnriquecida` es deliberadamente severa: exige captura **fechada** Y
cronograma con **al menos una fila**. Ante cualquier forma dudosa —campo
ausente, `null`, captura sin fecha, cronograma vacío, cronograma que no es
arreglo— responde `false`. La asimetría es deliberada: equivocarse hacia «no
enriquecido» cuesta una apertura; equivocarse hacia «enriquecido» deja un
proceso sin cronograma presentándose como completo, y eso es **un cero
silencioso con otro nombre**.

Implementado en `src/utils/sigp/colaEnriquecimiento.ts` (puro: sin red, sin
Firestore) y fijado por 34 tests en
`src/utils/sigp/__tests__/colaEnriquecimiento.test.ts` — 15 de ellos son formas
malformadas que deben dar `false`.
---

## 4 · (4) El tope de volumen · cómo se garantiza

Pediste que te diga cómo, no que lo prometa. Son **cuatro mecanismos
independientes**; cualquiera de ellos solo ya corta, y los cuatro tienen test.

### 4.1 · El tope es una constante del código, y bajar es lo único que la config puede

```
TOPE_APERTURAS_CORRIDA = 15      // constante exportada, sin setter
topeEfectivo(configurado) = min(TOPE_APERTURAS_CORRIDA, max(0, configurado ?? TOPE))
```

**La configuración solo puede bajar.** `topeEfectivo(10_000)` devuelve 15, y eso
es un test que fija **el número**, no la existencia del tope —la lección de
`docs/terminos-secop-acceso-automatizado.md` §7.1. Subirlo exige un PR, y un PR
significa que alguien mira.

### 4.2 · Un solo punto por donde puede salir una petición

Un único envoltorio sobre la red —llamémoslo `abrirDetalle`— es **la única
función del componente capaz de hacer una petición HTTP**. Lleva el contador
adentro. Ningún otro camino del código tiene acceso a `fetch`: el módulo de red
se exporta exclusivamente a través de ese envoltorio, y el test lo verifica
buscando que ningún otro archivo del codebase importe el transporte.

Un contador fuera del envoltorio cuenta lo que el código le dice que cuente. Un
contador dentro cuenta lo que **de verdad salió**.

### 4.3 · Aborta, no recorta

Al llegar al tope, la corrida **lanza y no escribe nada más**. Degradar en
silencio —seguir con menos, o seguir sin contar— es justamente la falla que el
tope viene a prevenir. El abort queda en R0 como `acceso: 'parcial'` con las
aperturas logradas, y el panel lo dice.

### 4.4 · El tope diario, además del de corrida

Dos corridas en un día no suman 30. Hay un segundo tope sobre el **día de
Bogotá**, leído de la bitácora (§7) y no de una variable en memoria: si la
bitácora del día ya tiene 15 aperturas, la corrida siguiente abre cero y lo
declara. Esto también cubre el caso de un defecto que relance el proceso.

### El número 15, ahora medido

Se midió antes de fijarlo, con distribución y no con promedio:
`scripts/sigp/medir-cola-enriquecimiento.mjs`, datos en
`docs/datos/cola-enriquecimiento.json`. **Ninguna consulta filtra por fecha**:
se agrupa POR día y las filas sin fecha caen en su propio grupo. La ventana de
análisis (90 días con dato, 28-ago → 27-nov-2026, 66 hábiles) es una decisión
declarada del análisis sobre el dato completo.

**Cota superior — portafolios nuevos por día hábil en el universo del radar:**

| | portafolios/día hábil |
|---|---:|
| mínimo | 2 |
| p25 | 78 |
| **mediana** | **93,5** |
| p75 | 115,8 |
| p90 | 130,5 |
| **p95** | **143,5** |
| p99 | 164,2 |
| máximo | 174 |

*(promedio 95,2 — anotado solo para mostrar que no sirve: mezcla hábiles con
fines de semana, cuya mediana es 2. Aparte, 2.854 portafolios sin fecha, no
atribuibles a ningún día.)*

**El p95 es 143,5, muy por encima de 15.** Pero es una **cota superior**: no
aplica el léxico ni descuenta lo ya enriquecido, y eso **no se puede medir sin
la llave de lectura**, porque el estado «ya tiene cronograma» vive en la
colección `licitaciones`. **No lo supongo.**

Lo que sí hay, y es repo y no conjetura, son **dos mediciones independientes de
la población que de verdad entra a la cola**, y concuerdan:

| fuente | medición | por día hábil |
|---|---|---:|
| `docs/radar-estado.md` §4 (#252, 11-nov-2026, contra la API real) | **111 documentos** persistidos en una ventana de solape de **14 días** | **≈ 8** |
| capturas del portal (`diseno-raspador-portal.md` §1) | «del orden de 10 al día» pasan el léxico, de 58 vivos | **≈ 10** |

**Propuesta: 15 se mantiene.** Queda por encima de las dos mediciones de la
población real (8 y 10), y a la vez un orden de magnitud por debajo de las
llegadas sin filtrar — de modo que un defecto en el filtro no puede convertirse
en un recorrido de 143 páginas: chocaría contra el tope y abortaría.

**La salvedad, que es la que importa:** si al conectar la llave de lectura la
cola real resulta por encima de 15 en su p95, el número sube con la medición al
lado — no el tope como idea, sino su valor. Y mientras eso no se mida, **lo que
queda por fuera no queda callado** (§3-bis), que es lo que vuelve tolerable un
tope posiblemente corto.

### Y un hallazgo que el tope NO resuelve: el atraso inicial

Portafolios del universo **sin desenlace**: **54.822** (cota superior; incluye
históricos estancados, y la cola real la define la bandeja de Activas del
radar, en Firestore). A 15 por corrida, masticar aunque sea una fracción de eso
tomaría **años**.

**Conclusión de diseño: el enriquecimiento es para el FLUJO, no para el
atraso.** El atraso no se arrastra en silencio a razón de 15 por día: o se
declara explícitamente fuera de alcance, o se autoriza aparte como acto único
con su propio tope y su propia bitácora. **No se mezcla con la corrida diaria**,
porque un atraso que entra por la misma puerta que el flujo desplaza
indefinidamente a los procesos nuevos, que son los únicos con ventana útil.

---

## 5 · (8) Separación técnica · que un defecto no tenga camino hacia una actuación

No basta con instruirlo. Tiene que ser **incapaz**.

| exigencia | cómo se vuelve imposible, no prohibido |
|---|---|
| **codebase separada** | `functions-portal/`, tercer codebase. Precedente real: `functions-radar/` ya existe como segundo, con su `package.json`, su build y su despliegue independiente (`--only functions:portal`) |
| **sin credenciales de SECOP II en el entorno** | no hay ninguna que poner: lee sin sesión. Y el arranque **aborta** si encuentra en su entorno cualquier variable con forma de credencial de SECOP — la ausencia se verifica, no se asume |
| **incapaz de llevar sesión** | el transporte va **sin cookies**: almacén de cookies deshabilitado y cabecera `Cookie` imposible de fijar. Aunque una credencial se filtrara al entorno, el componente no tiene por dónde usarla |
| **incapaz de operar transaccionalmente** | el transporte **solo admite `GET`**. Cualquier otro método lanza antes de tocar la red, con test. Una actuación en SECOP II —manifestar interés, suscribirse, ofertar— es un `POST`: no hay primitiva para hacerlo |
| **sin poder de escritura sobre el documento vivo** | ver abajo |

### El punto fino: cómo se le quita el poder de escritura de verdad

**Un servicio con Admin SDK se salta las reglas de Firestore.** Decir «las reglas
lo limitan» sería falso. Así que la propuesta es la contraria a la costumbre del
repositorio para funciones:

> El componente del portal **no usa Admin SDK**. Escribe como un **usuario
> dedicado de Firebase Auth** con claim `canal: 'portal'`, usando el SDK de
> cliente — de modo que **las reglas son la barrera real** y se pueden escribir
> por ruta:
>
> - `licitaciones/{id}/fuentes/portal` → write **solo** con `canal == 'portal'`
> - `licitaciones/{id}` (campos del documento vivo) → write **denegado** si
>   `canal == 'portal'`
> - `bitacora_portal/**` y `corridas_portal/**` → create sí, update y delete
>   **nunca** (§7)
>
> Con eso, «el raspador no escribe `cronograma.manifestacion`» deja de ser una
> promesa del código y pasa a ser una denegación del servidor.

**Esto requiere reglas nuevas, y las reglas no se despliegan sin tu OK
explícito** (CLAUDE.md, restricción 6). Van por `scripts/deploy-reglas.ps1`,
nunca `firebase deploy` directo.

---

## 6 · (5) No evasión · detención y aviso, cero astucia

### Las condiciones de detención, todas inmediatas y de corrida completa

| qué se ve | qué se hace |
|---|---|
| HTTP 403, 429, o cualquier 4xx que no sea 404 | **detener la corrida entera** |
| una página de verificación / reCAPTCHA | **detener**, y marcar `motivo: 'verificacion_pedida'` |
| redirección a inicio de sesión | **detener**, `motivo: 'sin_sesion_humana'` |
| estructura inesperada (huella distinta) | **detener**, `motivo: 'cambio_de_pantalla'` |
| `robots.txt` que no permite la ruta del detalle | **no empezar**: se lee una vez por corrida, antes de la primera apertura |

**Detención de corrida, no de página.** Si el portal dice que no, saltar al
siguiente proceso es exactamente la conducta que la directriz prohíbe.

### Lo que explícitamente NO hace

- **Cero reintentos agresivos.** Un único reintento, solo ante *timeout* de red
  puro, con espera fija. Nunca ante un 4xx, nunca ante algo con forma de bloqueo.
- **Cero rotación**: una sola dirección de salida, un solo User-Agent fijo y
  genérico que identifica al cliente sin datos de la empresa ni de personas,
  nunca disfrazado de navegador.
- **Cero cambio de identificadores**, cero sesiones alternas, cero proxies.
- **Ritmo fijo** entre aperturas, no adaptativo. Un ritmo que se acelera cuando
  el sitio responde rápido y se disimula cuando responde lento tiene la forma de
  una evasión, aunque la intención sea buena.
- **Nunca un cero silencioso.** Toda detención deja documento R0 del día y el
  panel deriva la frase del dato (§3 de `diseno-raspador-portal.md`). «Hoy no
  pude mirar» y «hoy no hay nada» no se pueden ver iguales.

### Y el criterio de corte, que sigue vigente y no es revisable

> **Si al construir resulta que el portal pide verificación por página, el
> bloque se descarta.** No se rodea. El camino de respaldo es el que ya
> funciona: conjunto abierto para detectar + apertura manual de lo que pasa el
> léxico.

---

## 7 · (7) La bitácora · artefacto de primera clase, escrito para un tercero

No es un log. Es **la prueba documental de que el volumen fue moderado**, y su
lector no somos nosotros: es un auditor de Trinorma, o un abogado, o alguien de
Colombia Compra. Eso cambia el diseño en cinco cosas concretas.

### La forma

```
bitacora_portal/{AAAA-MM-DD}/consultas/{secuencia}
```

Dos asientos por apertura, correlacionados por `secuencia`, **ambos
append-only**:

| asiento | cuándo se escribe | campos |
|---|---|---|
| `intento` | **antes** de la petición | fecha y hora con zona (`America/Bogota`), `proceso` (referencia + `noticeUID`), `url` exacta tal como se va a abrir, `apertura N de 15`, `corrida`, `version_raspador` |
| `resultado` | después | `estado_http`, `desenlace` en **frase** (ver abajo), `bytes`, `duracion_ms`, `huella_estructura` |

**Escritura por adelantado, a propósito.** Si el proceso muere a mitad de una
petición, la evidencia de que esa petición se hizo **ya está escrita**. Una
bitácora que se escribe solo al terminar puede perder justamente los registros
que un auditor querría ver.

### Las cinco decisiones que la hacen legible por un tercero

1. **El desenlace es una frase, no un enum.** `«Se abrió el detalle y se leyeron
   21 fechas del cronograma»`, `«El portal pidió verificación; la corrida se
   detuvo acá»`. Un `estado: 3` obliga al auditor a leer nuestro código para
   entender nuestra evidencia, lo cual la invalida como evidencia.
2. **El tope viaja en cada asiento** (`apertura 3 de 15`). El auditor verifica
   la moderación leyendo, sin recalcular nada ni confiar en nuestro resumen.
3. **Es inmutable por reglas**, no por costumbre: `create` sí, `update` y
   `delete` **nunca**, para todos los roles, incluido `admin`. Precedente exacto
   y ya en producción: `registros_horario`, donde nadie puede corregir el reloj.
   Un registro que el dueño puede editar no prueba nada.
4. **Trae un resumen diario derivado, de una página**, que se puede exportar sin
   saber nada del sistema: *«El N de diciembre de 2026 el componente consultó 7
   procesos del portal de SECOP II, entre las 06:31 y las 06:48, sin iniciar
   sesión, con un tope codificado de 15 consultas por corrida. Ninguna consulta
   fue reintentada. Detalle de las 7 abajo.»* Esa frase es el artefacto que se
   entrega; lo demás es su respaldo.
5. **Dice lo que no hizo.** El resumen declara explícitamente: sin sesión, sin
   búsquedas, sin descarga masiva, solo direcciones publicadas por el propio
   conjunto de datos abiertos del Estado. Una bitácora que solo cuenta aciertos
   deja al lector preguntándose qué no se le contó.

**Retención**: indefinida. Es evidencia, y ocupa kilobytes.

---

## 8 · Procedencia por campo, y quién gana

Sin cambios respecto de lo ya diseñado — se nombra para que el diseño quede
completo y no para rediscutirlo:

- cada valor enriquecido lleva **de qué canal vino, cuándo y con qué corrida**
  (`docs/identidad-radar-raspador.md` §4);
- **completa si falta, jamás reescribe** el campo que escribió una persona
  (`diseno-raspador-portal.md` §4);
- el conjunto abierto es el **registro de origen**; el portal **enriquece lo
  faltante y corrige la hora**; un conflicto real **no lo gana nadie en
  silencio** (§5 del mismo documento, tres casos).

---

## 9 · Orden de construcción · el primer incremento hace CERO peticiones

Esto es deliberado y resuelve la tensión entre *«no bloquea el desarrollo»* y
*«bloquea el despliegue»*: se puede construir y probar casi todo **sin tocar el
portal ni una vez**.

| paso | qué se construye | ¿toca el portal? | ¿sirve solo? |
|---|---|---|---|
| **E0** | R0, la declaración de la falla | **no** | **sí** — ya aprobado por separado, el panel deja de mostrar ceros silenciosos |
| **E1** | la cola (§3), el tope (§4), la bitácora (§7), con el **transporte inyectado** y una implementación que **se niega a hacer peticiones** | **no** | sí: deja probado por test el tope, la inmutabilidad de la bitácora y el resumen de una página |
| **E2** | el parseo del detalle sobre **HTML guardado a mano** de las capturas | **no** | sí |
| **E3** | el transporte real `GET` sin cookies, detrás de todas las compuertas | **sí** | — |

**E1 y E2 se pueden desplegar.** Un componente cuyo transporte se niega a salir
a la red no accede a nada. El único paso que necesita la compuerta del abogado
es **E3**.

---

## 10 · Las compuertas, y cuáles este modo YA no necesita

### Bloquean el despliegue de E3

1. **El concepto escrito del abogado de NEG** sobre la interpretación conjunta
   de los capítulos **VIII, XI y XIV** de los términos de SECOP II. Registrada
   como verificación en el protocolo de despliegue. **No bloquea el desarrollo
   de E0–E2.**
2. **Las reglas nuevas** del §5 (claim `canal`, inmutabilidad de la bitácora):
   aprobación explícita, `scripts/deploy-reglas.ps1`.
3. **El tope**: tu OK al número (§4).
4. **El criterio de corte**, que se evalúa *durante* E3: verificación por página
   ⇒ el bloque se descarta.

### Lo que este modo ya NO necesita, y vale decirlo

- **la llave compuesta** y su normalización declarada;
- **el reconciliador** y el emparejamiento reversible;
- **el aviso promovible**;
- **la verificación humana pendiente** sobre si el detalle publica el NIT y con
  qué puntuación escribe el nombre de la entidad — eso solo condiciona al modo
  descubrimiento;
- **a Karen resolviendo una verificación a las 7:00**: sin búsquedas, no hay
  pantalla de búsqueda que verificar. Si el detalle resulta verificado página a
  página, no se rodea: se descarta (§6).

---

## 11 · Lo que este diseño NO hace, escrito para que no se proponga de nuevo

- **No busca en el portal.** Ni «solo esta vez», ni «solo para los de hoy».
  Buscar es el otro modo, con sus propios problemas y su propio umbral.
- **No descubre procesos.** Si el conjunto abierto no lo trajo, no existe para
  este componente.
- **No abre todo.** Abrir los 58 de la lista está descartado de entrada por las
  capturas, y el tope lo hace imposible además de desaconsejado.
- **No recupera los dos días.** §2.
- **No usa la cuenta de NEG**, aunque sea legítima y Karen la use a diario
  (`diseno-raspador-portal.md` §1, con el argumento).
- **No resuelve el capítulo XI.** El bloqueo de derechos de autor sigue siendo
  pregunta de abogado y no se usa este documento como permiso.

---

## 12 · Qué hay que decidir para aprobarlo

1. **El número del tope** — 15, o el que digas (§4).
2. **El cambio de patrón para quitarle el poder de escritura**: usuario dedicado
   con claim en vez de Admin SDK (§5). Es la decisión con más consecuencia
   técnica del documento.
3. **Si E0–E2 se construyen ya**, aprovechando que no tocan el portal, o si todo
   espera el concepto del abogado.
