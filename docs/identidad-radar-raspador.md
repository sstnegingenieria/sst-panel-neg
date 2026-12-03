# Identidad de una licitación: medición, causa de los duplicados y diseño

**Fecha de la medición: 2 de diciembre de 2026.** Toda cifra de este documento
lleva su denominador al lado. Los nulos se cuentan aparte, nunca se descartan en
silencio. Ninguna consulta usa filtros `>=` sobre fechas (la trampa que ya nos
costó un proceso de Transmilenio): el histórico entra completo.

Fuente: dataset `p6dx-8zbt` de `datos.gov.co`, **9.105.313 filas** al 2-dic-2026.

> ## Lo que ya estaba hecho — crédito antes de nada
>
> Dos piezas de esto **ya existían en el repositorio** cuando empecé a medir, y
> no las presento como hallazgo:
>
> 1. **`id_del_portafolio` es lo que une las fases de un mismo proceso** — lo
>    documentó una sesión anterior en
>    [`licitacion.ts:247`](../src/types/sigp/licitacion.ts#L247), y el radar ya
>    lo persiste en `radar.portafolio`
>    ([`secopMapeo.ts:1319`](../src/utils/sigp/secopMapeo.ts#L1319)).
> 2. **La fusión de fases al ingerir ya está en producción desde el 14-nov-2026**
>    (PR #276, acto 3a): `resolverDestinoPorPortafolio`
>    ([`radarCorrida.ts:586`](../src/utils/sigp/radarCorrida.ts#L586)) decide a
>    qué documento va cada fila usando el portafolio, de modo que las fases de
>    una misma licitación **ya no nacen como documentos separados**. Ese PR midió
>    el defecto el 14-nov: 129 documentos eran 113 licitaciones, el 12 % de la
>    cola de Karen era la misma cosa dos veces.
>
> Lo que este documento agrega es: el comportamiento del portafolio sobre el
> histórico completo, la medición de la llave de reserva, el veredicto sobre el
> hash, **la diferencia exacta entre lo que el 3a arregló y lo que no**, y el
> hecho que reconfigura la opción B.

---

## 0. Resumen

1. **El portal NO expone `id_del_proceso`.** Son espacios de identificadores
   distintos. Pero el emparejamiento por ID **sí existe**, porque el conjunto
   abierto publica el puente él mismo en `urlproceso.url`.
2. **`id_del_portafolio` es identidad de calidad industrial**: 0 nulos y 100 %
   de cobertura en 9.105.313 filas, y **cero colisiones verdaderas** entre
   entidades en el histórico completo.
3. **El hash `709dedc4` no es la causa de los 16 grupos de duplicados.** Es una
   función pura y estable de `id_del_proceso`; la creación es idempotente desde
   siempre. **La causa — el ID derivado de la fase — ya se corrigió el 14-nov**
   en el enrutamiento, así que los 16 grupos son, con alta probabilidad, residuo
   anterior a esa fecha. El censo lo confirma o lo refuta.
4. **Lo que el 3a NO arregló, y hay que decirlo:** el ID del documento sigue
   siendo una cadena con forma de fase; la unión se logra por **consulta**, no
   porque la identidad resuelta sea el ID. Y el segundo espacio de
   identificadores (`hist_…` vs `secop_…`) sigue intacto.
5. **El hecho que reconfigura la opción B:** el portafolio existe **solo en
   datos abiertos**. Para los dos días de ventaja que la B compra, el raspador
   no puede conocerlo.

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
quiere capturar, y es donde el emparejamiento no existe (§3.0).

El 0,98 % sin `noticeUID` (88.807 filas de 9.105.313) no es un detalle
escondido: son filas cuyo enlace en el original lleva a la pantalla de ingreso
en vez de al aviso. Para esas, el puente no está en el dato.

### 1.2 `id_del_portafolio` sobre el histórico completo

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

#### Corrección a un comentario del código

[`radarCorrida.ts:645`](../src/utils/sigp/radarCorrida.ts#L645) dice, sobre la
cuarta vía de resolución: *«Si no hay portafolio, su propio doc id. El 9,1 % sin
portafolio no es una excepción: es el caso base»*.

**Ese 9,1 % no es la proporción de filas sin portafolio.** Es el complemento de
la medición de la línea anterior (*«cruzan 10.421 de 11.463, el 90,9 %»*): son
portafolios que en esa ventana aparecían con **una sola fase**, que es otra cosa
distinta. La medición de arriba lo deja claro: **en el origen no hay filas sin
portafolio — 0 nulos y 0 vacíos en 9.105.313.**

Esto no invalida la cuarta vía: como red de seguridad está bien que exista. Pero
conviene saber que **no cubre el 9,1 % de nada**, y que **cualquier documento del
pozo sin `radar.portafolio` es anterior al 14-nov** (cuando el campo entró), no
un hueco del origen. Eso es justamente lo que el censo cuenta aparte.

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
| **documentos de sobra que produciría un ID de fase SIN la fusión del 3a** | **53.333** | **26,2 % de 203.662** |
| portafolios que cruzan >1 referencia normalizada | 1.454 | 0,97 % de 150.329 |
| portafolios que cruzan >1 entidad | 4 | 0,003 % de 150.329 |

Ese 26,2 % es **la medida de lo que el 3a evita de aquí en adelante** y de lo que
el pozo puede cargar de antes del 14-nov. No es una afirmación sobre el pozo de
hoy: el pozo de hoy lo mide el censo (§5).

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

> ### ⚠ SUPERADO el 2-dic-2026 — ver `docs/llave-identidad-licitaciones.md`
>
> Esta sección midió la **versión débil** de la llave. La medición completa
> —combinaciones acumulativas, **tasa de partición además de la de colisión**, y
> el contraste de cada campo contra las capturas del portal— está en
> `docs/llave-identidad-licitaciones.md`, y **corrige tres cosas de abajo**:
>
> 1. **El 0,22 % de esta tabla es el costo de la normalización, no del campo de
>    entidad.** Quitar los espacios de la referencia —que era la normalización
>    de esta medición— **duplica** las colisiones. Conservándolos, la misma
>    llave baja a **0,022 % de las llaves y 0,04 % de las filas**.
> 2. **El «56 veces más sucia» queda en ~7 veces** con la normalización
>    corregida (0,022 % contra el 0,003 % del portafolio). Sigue siendo peor que
>    la identidad nativa, y la conclusión de la sección **no cambia de sentido**:
>    el portafolio gana. Cambia la magnitud.
> 3. **Faltaba la segunda tasa, y apunta al otro lado.** Una llave puede ser
>    buena evitando fusiones y desastrosa partiendo procesos. La partición de
>    esta llave es 0,97 % de los portafolios; la de una llave que incluyera la
>    fecha y hora de publicación sería **18,17 %**.
>
> Lo que **no** cambia: la cadena de siete reemplazos sigue siendo
> mantenimiento que el portafolio no pide, y la llave sigue siendo conjetura y
> no identificador propio de la fuente.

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
colisiones (4 casos en el universo del radar) y el radar **ya la guarda y ya la
usa para enrutar**. Lo que queda abierto no es obtenerla: es **si debe ser el ID
del documento** (§2.3) y **qué pasa cuando no está disponible** (§3.0).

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

**La creación siempre fue idempotente.** La sospecha queda **descartada con el
dato**.

### 2.2 La causa — y que ya se corrigió

La causa estaba un nivel más arriba: **el ID se deriva de `id_del_proceso`, que
es el identificador de una FASE**, así que cada fase era un documento propio —
individualmente idempotente, pero múltiple.

**Eso se corrigió el 14-nov-2026 (PR #276, acto 3a)** y está en producción. La
corrección no cambió el constructor del ID: cambió **el enrutamiento**. Antes de
escribir, `resolverDestinoPorPortafolio` decide a qué documento va cada fila, en
cuatro vías y en este orden:

1. si el doc id propio **ya existe**, se usa ese;
2. si no existe y hay portafolio, se busca un documento con ese portafolio;
3. si tampoco, pero **otra fila de la misma cosecha** comparte el portafolio, las
   dos van al mismo documento;
4. si no hay portafolio, su propio doc id.

El código explica por qué la vía 1 va primero y no la 2: preguntar por
portafolio antes podría mandar a otro documento una fila cuyo documento ya
existe, y la consulta no garantiza cuál devuelve primero cuando hay dos.
Abandonar de forma no determinista un documento que ya existe es peor que el
duplicado que se está arreglando. Es un razonamiento correcto, y **es
exactamente el que la opción B tendría que repetir** (§3.2).

**Entonces, ¿de dónde salen los 16 grupos?** Las dos hipótesis compatibles con
todo lo medido:

- **residuo anterior al 14-nov** — documentos que nacieron por fase antes de que
  existiera la fusión y que nadie volvió a tocar (la vía 1 los conserva por
  diseño: una vez separados, cada uno sigue existiendo por su propio id); y/o
- **los dos espacios de identificadores** del §2.3, que la fusión no cruza.

El censo distingue una de otra: un grupo de fases es una cadena con el mismo
portafolio; un cruce de canales se ve en los prefijos `hist_` y `secop_`.

### 2.3 Lo que el 3a NO arregló

Dos cosas, y las dos importan para el diseño.

**(a) El ID del documento sigue teniendo forma de fase.** La unión se logra por
una **consulta** (`where('radar.portafolio', 'in', …)`,
[`index.ts:380`](../functions-radar/src/index.ts#L380)), no porque la identidad
resuelta **sea** el ID. La diferencia no es estética:

- una consulta puede devolver cero resultados por una lectura desfasada y crear
  un documento nuevo; un ID derivado de la identidad no puede;
- una consulta necesita que el campo esté poblado **en el documento ya escrito**,
  no solo en la fila entrante;
- y la vía 1 (id propio primero) es obligatoria justamente porque la consulta no
  es determinista cuando ya hay dos.

Es la mejor solución posible **sin migrar los IDs**, y está bien razonada. Pero
es una red, no una garantía estructural.

**(b) El segundo espacio de identificadores sigue intacto.** Las importaciones
históricas usan otro constructor,
[`importarLicitaciones.ts:213`](../src/utils/sigp/importarLicitaciones.ts#L213):

```ts
return `hist_${legible}_${hash(claveProceso(numero))}`
```

construido sobre el **número de proceso de la entidad**, no sobre
`id_del_proceso`. Y los documentos `hist_…` **no llevan bloque `radar`**, así que
la consulta por `radar.portafolio` no los ve. Por lo tanto:

> **Un `hist_…` jamás puede coincidir con un `secop_…`, y la fusión del 3a no los
> cruza.** Cualquier licitación presente en los dos canales es un duplicado
> **garantizado por estructura**, sin importar cuántas veces se corra cada uno.

### 2.4 Costo medido de que la identidad sea el ID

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

### 3.0 El hecho que reconfigura la opción B

**`id_del_portafolio` existe solo en datos abiertos.** No lo publica el portal en
ninguna de las tres capturas que tenemos.

Para una licitación que datos abiertos ya trajo, la identidad correcta está
disponible y las dos opciones funcionan. Pero **los dos días de ventaja que la
opción B compra son precisamente los días en que datos abiertos todavía no la
trajo** — y en esos días el raspador **no puede conocer el portafolio**. Las
cuatro vías de `resolverDestinoPorPortafolio` caerían todas en la cuarta: su
propio id.

Entonces la opción B, tal como está planteada, obliga a:

1. acuñar una identidad provisional con lo que el portal sí da (el `NTC`),
2. y reconciliarla contra el portafolio cuando datos abiertos aparezca.

Eso es **deduplicar después del hecho** — exactamente lo que la premisa descartó
("no se resuelve deduplicando sino haciendo la duplicación estructuralmente
imposible"). No es imposible de hacer bien, pero no es "una sola función de
identidad": es una función de identidad **más** un reconciliador con su propio
estado, sus propias carreras y su propia forma de fallar en silencio.

> ### DECIDIDO el 2-dic-2026 · la B no se diseña todavía, y el umbral está fijado
>
> La medición de la llave fuerte **no bajó al nivel del portafolio** (0,022 %
> contra 0,003 %), así que la B sigue necesitando reconciliador y este §3.0
> sigue vigente tal como está.
>
> Lo que se decidió es **cuándo** se vuelve a mirar: la B queda detrás del
> umbral de `docs/tamano-dataset-serie-diaria.md` §4-bis, **escrito por adelantado
> y no a criterio posterior**. Mientras el umbral no se cumpla, el único modo
> que se diseña y se construye es el de enriquecimiento (§3.1, la opción A):
> `docs/diseno-raspador-enriquecimiento.md`.

### 3.1 Opción A — el raspador nunca crea

El raspador **solo enriquece documentos que ya existen**: cronograma, hora
exacta, UNSPSC. Si no encuentra el documento, no escribe: anota en la bitácora
"vi este proceso en el portal y no está en el pozo" y sigue.

**Qué cuesta.**

- Se pierden los dos días de ventaja sobre la fuente. Una licitación que el
  portal publica hoy entra al pozo cuando datos abiertos la publique.
- Hay que construir el emparejamiento de enriquecimiento. Es barato: la URL del
  portal con su `noticeUID` **ya está guardada** en el documento, así que el
  raspador sabe exactamente a qué documento pertenece lo que leyó. Es una
  búsqueda por un campo que ya existe.
- Hay que construir el aviso de "visto en el portal, ausente en el pozo" — que no
  es consuelo: es la medición que diría, con dato propio, cuánto valen realmente
  los dos días.

**Qué garantiza.** La duplicación es imposible **por construcción**, no por
corrección: hay un solo escritor que crea. No hay función de identidad que pueda
estar mal porque no hay segunda creación que resolver. Y **no toca** el
enrutamiento del 3a, que queda como está.

### 3.2 Opción B — un punto único de resolución de identidad

Los dos escritores pasan por una sola función de resolución de identidad, una
sola implementación, un juego de pruebas, y **la identidad resuelta ES el ID del
documento**, de modo que una segunda escritura sobrescribe en vez de duplicar.

**A favor:** la mitad de esa pieza ya existe y está probada —
`resolverDestinoPorPortafolio` es ese punto único para el radar, con sus
tests. Extenderla no es empezar de cero.

**Qué cuesta, con el hecho de §3.0 encima.**

- La función de identidad **no es una función**: son dos caminos.
  - Vía datos abiertos: `portafolio` → ID. Limpio, medido, 4 colisiones en
    203.662.
  - Vía portal, sin portafolio: identidad provisional derivada del `NTC`.
- Para que "la identidad resuelta sea el ID" hay que **migrar los IDs** (§2.4),
  no solo enrutar. Hoy el ID tiene forma de fase y la unión es por consulta.
- Hay que construir un **reconciliador**: cuando datos abiertos publique el
  portafolio de un proceso que entró como provisional, hay que fusionar el
  documento provisional con el definitivo. Fusionar significa decidir qué pasa
  con el estado humano (`estado`, `motivo_descarte`, `revisado_por`), con las
  subcolecciones de otros dueños, y con el ID que alguien ya pudo haber citado.
- Mientras el reconciliador no haya corrido, el pozo contiene documentos con dos
  esquemas de identidad convivientes. Eso no es un estado de segundos: es de
  días.
- Y la no-determinación que el 3a resolvió con "id propio primero" vuelve a
  aparecer, ahora entre un id provisional y uno definitivo.

**Qué gana.** Los dos días. Y eso puede valer mucho: la cadencia medida dice que
la manifestación se abre, 5 días después (mediana) se abre la fase de oferta, y 4
días después vence. Dos días sobre una ventana de 9 no son cosméticos.

### 3.3 Qué recomiendo, y la única cosa que lo cambiaría

**Recomiendo la A**, por una razón que no es de esfuerzo sino de qué se puede
garantizar: la A hace la duplicación imposible; la B la hace improbable
condicionada a que un reconciliador sea correcto. Y el reconciliador es
exactamente la clase de pieza que funciona hasta el día en que una fase llega
fuera de orden — el mismo riesgo que el 3a ya tuvo que razonar con cuidado para
un caso más simple.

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
> Dónde mirar: la barra de direcciones, el cuerpo de la página, y cualquier
> enlace tipo "Ver proceso" / "Ver expediente" / "Ver portafolio".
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

   **Predicción falsable:** cada uno de los 16 grupos es una cadena de fases
   anterior al 14-nov — mismo `id_del_portafolio`, mismo número de proceso salvo
   los sufijos de fase, `id_secop` distintos. El script marca con `[!]` cualquier
   grupo que **no** encaje en eso, y reporta aparte los documentos sin
   `radar.portafolio` y el reparto de prefijos `hist_` / `secop_`. Si aparece un
   `[!]`, o si los prefijos están mezclados dentro de un grupo, la causa de ese
   grupo es otra y hay que mirarla antes de tocar nada.
3. La obligación de decidir — el último metro — va antes que el raspador. No
   cambia con nada de este documento. Y no es la respuesta a un caso: es lo
   que el registro del área hoy no puede mostrar de sí mismo, medido en
   [`lo-que-el-registro-no-sabe.md`](lo-que-el-registro-no-sabe.md).
4. Y la compuerta sigue en pie: **el raspador no toca producción hasta que exista
   el concepto escrito del abogado de NEG sobre la interpretación conjunta de los
   capítulos VIII, XI y XIV.** No bloquea el desarrollo; bloquea el despliegue.

---

## 6 · Lo que este documento NO dice

- No dice cuántos documentos de sobra hay **hoy en el pozo**. Dice que un ID de
  fase sin fusión produciría 26,2 % de sobra sobre las filas del universo del
  radar (53.333 de 203.662) y que la fusión del 3a lo evita desde el 14-nov. El
  número del pozo lo pone el censo, con su fecha.
- No dice que el 3a esté mal. Dice que es la mejor solución posible sin migrar
  IDs, que su razonamiento sobre el orden de las vías es correcto, y que es una
  red y no una garantía estructural — distinción que solo importa para decidir la
  opción B.
- No dice que el portal no exponga el portafolio. Dice que **en las tres capturas
  que tenemos no aparece**, y deja la pregunta abierta con quién la responde.
- No elige entre A y B. Recomienda A, dice qué cuesta cada una y deja la
  decisión donde corresponde.
- No propone migrar nada todavía. Mide lo que costaría (§2.4) y nada más: la
  migración se diseña después del censo, cuando se sepa qué estado humano hay
  realmente en juego.
