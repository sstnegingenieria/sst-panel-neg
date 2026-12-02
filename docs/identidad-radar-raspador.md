# Identidad de una licitación: medición, causa de los duplicados y diseño

**Fecha de la medición: 2 de diciembre de 2026.** Toda cifra de este documento
lleva su denominador al lado. Los nulos se cuentan aparte, nunca se descartan en
silencio. Ninguna consulta usa filtros `>=` sobre fechas (la trampa que ya nos
costó un proceso de Transmilenio): el histórico entra completo.

Fuente: dataset `p6dx-8zbt` de `datos.gov.co`, **9.105.313 filas** al 2-dic-2026.

---

## 0. Lo que se preguntó y lo que salió

La pregunta era si el raspador y el radar pueden duplicar, y la posición era que
eso no se resuelve deduplicando sino haciendo la duplicación imposible por
construcción. Para eso había que medir la identidad antes de diseñar nada.

Lo que salió de medirla:

1. **El portal NO expone `id_del_proceso`.** Son espacios de identificadores
   distintos. Pero el emparejamiento por ID **sí existe**, porque el conjunto
   abierto publica el puente él mismo en `urlproceso.url`.
2. **`id_del_proceso` no es el identificador de una licitación: es el de una
   FASE.** El identificador de proceso existe, se llama `id_del_portafolio`, y
   el radar **ya lo trae guardado**.
3. **El hash `709dedc4` no es la causa de los 16 grupos de duplicados.** Es una
   función pura y estable de `id_del_proceso`; la creación ya es idempotente. La
   causa es que el ID del documento se deriva de la FASE, más un segundo espacio
   de identificadores incompatible por construcción.
4. **El hecho que reconfigura la opción B:** el identificador correcto existe
   **solo en datos abiertos**. Para los dos días de ventaja que la B compra, el
   raspador no puede conocerlo.

---

## 1 · Medición de la identidad

### 1.1 ¿Expone el portal el mismo identificador que `id_del_proceso`?

**No, y la evidencia de CATAM lo dice bien.** En ese caso aparecen tres cadenas:

| Cadena | Dónde vive | Qué es |
|---|---|---|
| `CO1.REQ.11325688` | datos abiertos (`id_del_proceso`) | identificador de una **fase** del proceso |
| `CO1.NTC.11188054` | portal (`noticeUID` de la URL) | identificador del **aviso** de esa fase |
| `CO1.OPDOS.32565490` | portal | identificador interno de la pantalla |

Son espacios distintos. Un `CO1.REQ.*` no se busca en el portal y un
`CO1.NTC.*` no aparece como `id_del_proceso` en ninguna fila de los 9.105.313.

**Pero el emparejamiento no hay que adivinarlo: el conjunto abierto publica la
correspondencia.** La columna `urlproceso` es de tipo `url`, y su subcolumna
`.url` trae la dirección del portal con el `noticeUID` adentro:

| | filas | % de 9.105.313 |
|---|---|---|
| URL con `noticeUID=CO1.NTC.*` | 9.016.506 | 99,02 % |
| URL que solo apunta a la página de ingreso (sin `noticeUID`) | 88.807 | 0,98 % |
| **nulos** | **0** | **0 %** |

Y **cero** `id_del_proceso` carga más de una URL de aviso real: la
correspondencia `REQ ↔ NTC` es una biyección donde existe.

Consecuencia: **para una licitación que datos abiertos ya publicó, el
emparejamiento portal ↔ datos abiertos es exacto y no requiere heurística.** Lo
que el portal no resuelve es el caso inverso — una licitación que el portal
publicó y datos abiertos todavía no. Ese caso es exactamente el que la opción B
quiere capturar, y es donde el emparejamiento no existe (§3.3).

El 0,98 % sin `noticeUID` (88.807 filas de 9.105.313) no es un hallazgo menor
escondido: son filas cuyo enlace en el original lleva a la pantalla de ingreso en
vez de al aviso. Para esas, el puente no está en el dato y habría que buscarlo
por otro camino o aceptar que no se emparejan.

### 1.2 El identificador que sí es de proceso: `id_del_portafolio`

**`id_del_portafolio` une las fases de un mismo proceso.** Esto **ya estaba
documentado en el repositorio** por una sesión anterior, en
[`licitacion.ts:247`](../src/types/sigp/licitacion.ts#L247) — no lo presento
como hallazgo nuevo. Lo que esta medición agrega es el comportamiento del campo
sobre el histórico completo y sobre el universo del radar.

Sobre las 9.105.313 filas:

| | conteo | % de 9.105.313 |
|---|---|---|
| con prefijo `CO1.BDOS.` | 9.105.313 | 100 % |
| vacíos (`''`) | 0 | 0 % |
| **nulos** | **0** | **0 %** |

Portafolios distintos en el histórico completo: **8.867.933**.

Caso de prueba, `ICBF-SAMC-001-2024-QUI` — tres filas, tres `id_del_proceso`
distintos, **un solo portafolio**:

| `id_del_proceso` | fase | `id_del_portafolio` |
|---|---|---|
| `CO1.REQ.6751870` | Presentación de observaciones | `CO1.BDOS.6625034` |
| `CO1.REQ.6804655` | Manifestación de interés | `CO1.BDOS.6625034` |
| `CO1.REQ.6838917` | Presentación de oferta | `CO1.BDOS.6625034` |

CATAM confirma el mismo patrón: `CO1.BDOS.11135846` agrupa
`CO1.REQ.11325688`/`NTC.11188054`, `CO1.REQ.11412344`/`NTC.11266280` y
`CO1.REQ.11442462`/`NTC.11294739`, de una sola entidad.

### 1.3 ¿Colisiona el portafolio entre entidades? — el conteo, no la impresión

De los **8.867.933** portafolios del histórico completo, **19 cruzan más de un
valor de `entidad`** (0,0002 % de 8.867.933).

Inspeccioné tres de los 19 y los tres tienen **el mismo `nit_entidad` y el mismo
`codigo_entidad`**; lo que cambió fue la cadena de texto del nombre:

| portafolio | nombres que aparecen | NIT / código |
|---|---|---|
| (1) | RAMA JUDICIAL… → DESAJ CUNDINAMARCA - AMAZONAS | idénticos |
| (2) | ALCALDIA MUNICIPAL DE LA UNION → MUNICIPIO DE LA UNION ANTIOQUIA | idénticos |
| (3) | INSTITUTO DE TRANSPORTES Y TRANSITO DEL HUILA → ITTHUILA | idénticos |

Es decir: **cero colisiones verdaderas entre entidades en 9.105.313 filas**. Los
19 casos son entidades que se renombraron a sí mismas entre fases.

Ese mismo dato tiene un corolario incómodo para cualquier llave que use el
nombre de la entidad: **la cadena `entidad` no es estable dentro de un mismo
proceso.** Una llave "referencia + nombre de entidad" no solo junta lo que no
debe — además **parte en dos lo que sí es una sola licitación**.

### 1.4 El universo del radar

Mismo filtro de ingesta del radar (Bogotá D.C. + Cundinamarca, las 4 modalidades
que ingiere), **histórico completo, sin filtros de fecha**:

| | conteo | % |
|---|---|---|
| filas (fases) | 203.662 | — |
| portafolios distintos (= licitaciones reales) | 150.329 | — |
| **documentos de sobra si el ID sale de la fase** | **53.333** | **26,2 % de 203.662** |
| portafolios que cruzan >1 referencia normalizada | 1.454 | 0,97 % de 150.329 |
| portafolios que cruzan >1 entidad | 4 | 0,003 % de 150.329 |

Los 1.454 que cruzan más de una referencia **no son un defecto del portafolio**:
son procesos donde la entidad editó la referencia entre fases. El portafolio los
mantiene unidos; la referencia los habría partido. El portafolio es *más*
correcto ahí, no menos.

**Dos métodos independientes convergen.** La medición anterior, por cadena de
fases (heurística de referencia + ventana temporal), dio 151.779 licitaciones y
51.883 sobrantes (25,5 % de 203.662). El portafolio da 150.329 y 53.333 (26,2 %).
La diferencia entre los dos, 1.450 licitaciones, es del mismo orden que los 1.454
portafolios multi-referencia — o sea, la heurística partía exactamente los
procesos cuya referencia fue editada. Coherente.

### 1.5 La llave de reserva, medida

Se pidió evaluar `referencia_del_proceso` normalizada + entidad como alternativa.
Medido en el universo del radar, histórico completo, sin filtros de fecha:

| llave | grupos que mezclan procesos distintos | documentos afectados |
|---|---|---|
| `id_del_portafolio` | 4 | 4 de 203.662 (0,002 %) |
| referencia normalizada + entidad | 223 | 448 de 203.662 (0,22 %) |

**La llave de reserva es unas 56 veces más sucia**, y además necesita una cadena
de siete reemplazos para quitar los sufijos de fase del número — mantenimiento
que el portafolio no pide. En el histórico completo, `referencia_del_proceso`
normalizada se comparte entre entidades en **357.530** casos (trampa 10 de
`secopMapeo.ts`, ya documentada).

**Conclusión de la parte 1:** la identidad de proceso existe, es nativa del
origen, está completa (0 nulos en 9.105.313), es prácticamente libre de
colisiones (4 casos en el universo del radar) y **el radar ya la guarda** en
`radar.portafolio` ([`secopMapeo.ts:1319`](../src/utils/sigp/secopMapeo.ts#L1319)).
Lo que falta no es obtenerla: es **usarla como identidad**.

---

## 2 · El ID actual: qué es `709dedc4`

El documento de CATAM es `secop_CO1_REQ_11325688_709dedc4`. El constructor está
en [`secopMapeo.ts:876`](../src/utils/sigp/secopMapeo.ts#L876):

```ts
export function docIdSecop(idProceso: string, hash: (s: string) => string): string {
  const legible = idProceso
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100)
  return `secop_${legible}_${hash(idProceso.trim())}`
}
```

y el `hash` que se le inyecta en producción está en
[`functions-radar/src/index.ts:154`](../functions-radar/src/index.ts#L154):

```ts
const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
```

**Reproducido:** `sha1('CO1.REQ.11325688')` → `709dedc4…` ✓.

### 2.1 El veredicto: el hash NO es la causa

`709dedc4` es **una función pura y determinística de `id_del_proceso`**. No usa
la hora, ni la corrida, ni el contenido de la fila, ni nada volátil. La misma
fila produce el mismo ID en todas las corridas, para siempre.

**La creación ya es idempotente.** La sospecha queda **descartada con el dato**.

### 2.2 La causa real (y sí implica rehacer el esquema de IDs)

El problema está un nivel más arriba: **el ID se deriva de `id_del_proceso`, que
es el identificador de una FASE.**

Cada fase de una licitación es, para el radar, un documento propio —
individualmente idempotente, pero múltiple. Una licitación que pasa por
observaciones → manifestación → oferta produce **tres documentos**, cada uno
perfectamente estable. El radar no está duplicando por error: está haciendo
exactamente lo que el esquema le pide, y el esquema pide lo incorrecto.

Medido: **53.333 documentos de sobra sobre 203.662 filas del universo del radar
(26,2 %)**. Cuánto de eso cayó en el pozo real depende de la ventana que se usó
en cada corrida; a 12 días de solape el promedio es 1,16 filas por portafolio, en
el año es 1,50 — por eso con el solape en 4 el problema estaba escondido.

### 2.3 Y hay un segundo espacio de identificadores, incompatible por diseño

Las importaciones históricas usan otro constructor,
[`importarLicitaciones.ts:213`](../src/utils/sigp/importarLicitaciones.ts#L213):

```ts
return `hist_${legible}_${hash(claveProceso(numero))}`
```

Esto se construye sobre el **número de proceso de la entidad**, no sobre
`id_del_proceso`. Por lo tanto:

> **Un `hist_…` jamás puede coincidir con un `secop_…`.** Cualquier licitación
> presente en los dos canales es un duplicado **garantizado por estructura**, sin
> importar cuántas veces se corra cada uno.

Eso son dos causas distintas, las dos estructurales, y las dos se arreglan con lo
mismo: **que la identidad del documento sea la identidad del proceso, no la del
registro que lo trajo.**

### 2.4 Costo medido de cambiar el esquema de IDs

Reconocimiento hecho antes de proponer nada:

| | hallazgo |
|---|---|
| Referencias a `docIdSecop` | solo la ingesta del propio radar |
| `licitacion_id` desde otras colecciones | **cero** referencias cruzadas |
| URLs marcables / rutas de usuario | **no** usan el doc id (`radarRutas.ts` es una **guarda de escritura**, no ruteo) |
| Lo que una migración TIENE que arrastrar | el estado puesto por una persona: `estado`, `motivo_descarte`, `override_manual`, `revisado_por`, `revisado_en`, `capacidad_manual` |
| Lo que el radar deliberadamente no posee | las subcolecciones `requisitos` y `adjuntos` — tienen otros dueños y una migración de IDs las dejaría huérfanas si no se mueven también |

O sea: el cambio es **más barato de lo que parece** en acoplamiento (nadie
apunta a esos IDs desde afuera) y **más delicado de lo que parece** en datos (hay
decisiones humanas y subcolecciones de otros dueños colgando de cada ID).

---

## 3 · El diseño: dos opciones

Antes de las opciones, el hecho que las ordena.

### 3.0 El hecho que reconfigura la opción B

**`id_del_portafolio` existe solo en datos abiertos.** No lo publica el portal en
ninguna de las tres capturas que tenemos.

Para una licitación que datos abiertos ya trajo, la identidad correcta está
disponible y las dos opciones funcionan. Pero **los dos días de ventaja que la
opción B compra son precisamente los días en que datos abiertos todavía no la
trajo** — y en esos días el raspador **no puede conocer el portafolio**.

Entonces la opción B, tal como está planteada, obliga a:

1. acuñar una identidad provisional con lo que el portal sí da (el `NTC`),
2. y reconciliarla contra el portafolio cuando datos abiertos aparezca.

Eso es **deduplicar después del hecho** — exactamente lo que la premisa descartó
("no se resuelve deduplicando sino haciendo la duplicación estructuralmente
imposible"). No es imposible de hacer bien, pero no es "una sola función de
identidad": es una función de identidad **más** un reconciliador con su propio
estado, sus propias carreras y su propia forma de fallar en silencio.

### 3.1 Opción A — el raspador nunca crea

El raspador **solo enriquece documentos que ya existen**: cronograma, hora
exacta, UNSPSC. Si no encuentra el documento, no escribe: anota en la bitácora
"vi este proceso en el portal y no está en el pozo" y sigue.

**Qué cuesta.**

- Se pierden los dos días de ventaja sobre la fuente. Una licitación que el
  portal publica hoy entra al pozo cuando datos abiertos la publique.
- Hay que construir el emparejamiento de enriquecimiento. Es barato: la URL del
  portal con su `noticeUID` **ya está guardada** en el documento, así que el
  raspador sabe exactamente a qué documento pertenece lo que leyó (y no al
  revés). Es una búsqueda por un campo que ya existe.
- Hay que construir el aviso de "visto en el portal, ausente en el pozo" — que no
  es consuelo: es la medición que diría, con dato propio, cuánto valen realmente
  los dos días.

**Qué garantiza.** La duplicación es imposible **por construcción**, no por
corrección: hay un solo escritor que crea. No hay función de identidad que pueda
estar mal porque no hay segunda creación que resolver.

### 3.2 Opción B — un punto único de resolución de identidad

Los dos escritores pasan por una sola función de resolución de identidad, una
sola implementación, un juego de pruebas, y **la identidad resuelta ES el ID del
documento**, de modo que una segunda escritura sobrescribe en vez de duplicar.

**Qué cuesta, con el hecho de §3.0 encima.**

- La función de identidad **no es una función**: son dos caminos.
  - Vía datos abiertos: `portafolio` → ID. Limpio, medido, 4 colisiones en
    203.662.
  - Vía portal, sin portafolio: identidad provisional derivada del `NTC`.
- Hay que construir un **reconciliador**: cuando datos abiertos publique el
  portafolio de un proceso que entró como provisional, hay que fusionar el
  documento provisional con el definitivo. Fusionar significa decidir qué pasa
  con el estado humano (`estado`, `motivo_descarte`, `revisado_por`), con las
  subcolecciones de otros dueños, y con el ID que alguien ya pudo haber citado en
  una conversación.
- Mientras el reconciliador no haya corrido, el pozo contiene documentos con dos
  esquemas de identidad convivientes. Eso no es un estado transitorio de
  segundos: es de días.
- Y hay que migrar el histórico de todas formas (§2.4), porque los `hist_…` y los
  `secop_…` siguen sin cruzarse.

**Qué gana.** Los dos días. Y eso puede valer mucho: la cadencia medida dice que
la manifestación se abre, 5 días después (mediana) se abre la fase de oferta, y 4
días después vence. Dos días sobre una ventana de 9 no son cosméticos.

### 3.3 Qué recomiendo, y la única cosa que lo cambiaría

**Recomiendo la A**, por una razón que no es de esfuerzo sino de qué se puede
garantizar: la A hace la duplicación imposible, la B la hace improbable
condicionada a que un reconciliador sea correcto. Y el reconciliador es
exactamente la clase de pieza que funciona hasta el día en que una fase llega
fuera de orden.

Pero **la decisión de si los dos días valen la complejidad no es mía.** La A
renuncia a una ventaja real sobre una ventana de 9 días; eso es una decisión de
negocio y es de Giovanny.

**Y hay un solo hecho que voltearía la recomendación a B, y es barato de
averiguar:**

> ### ❓ Pregunta abierta para Giovanny — una mirada, no un raspado
>
> **¿La página de detalle de un proceso en el portal muestra en alguna parte un
> identificador que empiece por `CO1.BDOS.`?**
>
> Dónde mirar: la barra de direcciones, el cuerpo de la página, y cualquier enlace
> tipo "Ver proceso" / "Ver expediente" / "Ver portafolio".
>
> - **Si la respuesta es sí** → el raspador puede conocer la identidad correcta
>   desde el primer momento, el reconciliador desaparece, la opción B deja de
>   costar lo que cuesta y **la recomendación pasa a B**.
> - **Si la respuesta es no** → se confirma lo medido y la recomendación se
>   queda en A.
>
> Esto **no se verifica raspando** — no hace falta y no corresponde. Lo confirma
> una mirada humana, y ya tenemos quién.

---

## 4 · El requisito que va en las dos opciones: procedencia por campo

Independiente de A o B: **cada campo guarda de qué canal vino.** Directriz 7
aplicada al dato. Si mañana preguntan de dónde salió una hora, hay que poder
responderlo sin adivinar.

El radar ya tiene el lugar donde esto vive: `ProcedenciaRadar`, el bloque `radar`
del documento ([`licitacion.ts:208`](../src/types/sigp/licitacion.ts#L208)). Hoy
guarda procedencia **del documento** (`senal`, `terminos`,
`vocabulario_version`, `corrida`, `fase`, `fases_previas`, `portafolio`,
`origen_fecha`). Lo que falta es procedencia **por campo**.

Forma propuesta — un mapa al lado del dato, no envolviendo el dato (envolver cada
valor en `{valor, origen}` rompería a todos los lectores actuales):

```
radar.procedencia_campos: {
  'cronograma.cierre':        { canal: 'fuente_abierta', corrida: '…', leido_en: '…' },
  'cronograma.manifestacion': { canal: 'portal',         corrida: '…', leido_en: '…' },
  'presupuesto_oficial':      { canal: 'fuente_abierta', corrida: '…', leido_en: '…' },
}
```

Tres reglas para que esto no se vuelva decoración:

1. **El canal es dato obligatorio al escribir, no opcional.** Un campo que un
   escritor toca sin declarar canal es un defecto del escritor.
2. **La regla de precedencia se escribe una vez y se declara explícita.** La
   propuesta que estaba sobre la mesa — datos abiertos es el registro de origen,
   el portal enriquece y corrige la hora — **se sostiene con lo medido**: datos
   abiertos trae la identidad (el portafolio) y el portal trae la precisión (la
   hora exacta y la fecha de manifestación, que datos abiertos no publica).
   Ninguno de los dos es "mejor": tienen competencias distintas, y la
   precedencia debe ser **por campo**, no por canal.
3. **Un campo que el portal corrige guarda también el valor anterior**, para que
   "el portal corrigió la hora" sea verificable y no una afirmación.

---

## 5 · Secuencia

El orden no se negocia:

1. **El acto 3b — los 16 grupos de duplicados del pozo real — va ANTES de que el
   raspador escriba una sola vez.** No se construye un segundo escritor sobre un
   problema de identidad sin resolver.
2. Para eso está [`scripts/sigp/censo-identidad-radar.mjs`](../scripts/sigp/censo-identidad-radar.mjs):
   solo lectura, sin dependencias, con la fecha al lado del número. Lo corre
   Giovanny con la llave de LECTURA:

   ```
   node scripts/sigp/censo-identidad-radar.mjs --llave <ruta del .json>
   ```

   **Predicción falsable:** cada uno de los 16 grupos es una cadena de fases —
   mismo `id_del_portafolio`, mismo número de proceso salvo los sufijos de fase,
   `id_secop` distintos. El script marca con `[!]` cualquier grupo que **no**
   encaje en eso. Si aparece un `[!]`, la causa de ese grupo es otra y hay que
   mirarla antes de tocar nada.
3. La obligación de decidir — el último metro, lo que habría evitado CATAM — va
   antes que el raspador. No cambia con nada de este documento.
4. Y la compuerta sigue en pie: **el raspador no toca producción hasta que exista
   el concepto escrito del abogado de NEG sobre la interpretación conjunta de los
   capítulos VIII, XI y XIV.** No bloquea el desarrollo; bloquea el despliegue.

---

## 6 · Lo que este documento NO dice

- No dice cuántos documentos de sobra hay **hoy en el pozo**. Dice que la
  estructura produce 26,2 % de sobra sobre las filas del universo del radar
  (53.333 de 203.662) y que el pozo real se mide corriendo el censo. El número
  del pozo lo pone el censo, con su fecha.
- No dice que el portal no exponga el portafolio. Dice que **en las tres capturas
  que tenemos no aparece**, y deja la pregunta abierta con quién la responde.
- No elige entre A y B. Recomienda A, dice qué cuesta cada una y deja la
  decisión donde corresponde.
- No propone migrar nada todavía. Mide lo que costaría (§2.4) y nada más: la
  migración se diseña después del censo, cuando se sepa qué estado humano hay
  realmente en juego.
