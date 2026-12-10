# Expansión del vocabulario del radar — propuesta medida

*Instrucción 24 del buzón, 9-dic-2026. **Este documento no cambia el léxico.**
Entrega la lista medida para que Giovanny la confirme; aplicarla es un PR
aparte que después re-corre el dry-run del 1b.*

> ## Lo que hay que saber antes de leer las tablas
>
> 0. **⚠ LO MÁS IMPORTANTE NO ERA EL LÉXICO.** La ingesta admite por «código
>    **o** texto»; el acto **1b** retira por «**no** texto» a secas. En esta
>    ventana **6.336 de los 6.366 procesos que entran, entran por CÓDIGO** — la
>    rama del léxico admite **30 en todo el año**. Y **4.017 procesos que
>    entran por código fallan la pregunta del 1b, de los cuales 3.855 tienen
>    clase en el RUP de NEG.** Expandir el léxico mueve ~20 procesos/año; la
>    grieta del 1b alcanza a 3.855. **Ver §8 antes de decidir la lista.**
> 0-bis. **Y no hay lista de términos que resuelva esto.** El universo completo
>    donde el léxico puede actuar son **160 procesos al año** (§8-bis), y los
>    tokens frecuentes ahí son `SERVICIOS`, `MUNICIPIO`, `MANTENIMIENTO`,
>    `PRESTACION` — las palabras que un léxico justamente no puede tener.
> 1. **El emparejamiento es EXACTO.** `SUBESTACION` no empareja
>    `SUBESTACIONES`. No hay raíces ni subcadenas. La hipótesis venía en
>    singular, así que cada término se mide en sus variantes por separado.
> 2. **Agregar un bigrama no es lo mismo que agregar una palabra.** Un bigrama
>    es un «término fuerte» y además **derrota a los negativos**. Es una
>    decisión por término, no en bloque.
> 3. **La expansión no revierte el 1b.** La hipótesis completa toca 34 de los
>    143 títulos a retirar; los otros 109 siguen siendo retiro y medidos tienen
>    razón para serlo.
> 4. **Los conteos de recuperación son ANTES del piso de $20M.** `ingerirSecop`
>    no aplica el piso; lo aplica `planearEscritura`. Cada tabla trae la
>    columna `<$20M` con los que no nacerían de todos modos.

---

## 1 · El mecanismo exacto, porque de él depende cómo se añaden términos

Fuente: `src/types/sigp/vocabularioNeg.ts` (no `utils/`, donde la instrucción
lo ubicaba). Léxico vigente **v1.1**: **43 términos** (13 unigramas, 30
bigramas) y **un** negativo, `SOFTWARE`.

### 1.1 · Los tres pasos

| paso | qué hace | función |
|---|---|---|
| normalizar | quita tildes, pasa a MAYÚSCULAS, cambia todo lo que no sea letra o dígito por espacio, colapsa espacios | `normalizarObjeto` |
| tokenizar | parte en palabras, **descarta las de menos de 4 letras** y las 68 palabras funcionales, y produce el conjunto de **unigramas + bigramas de consecutivas** | `terminosDelObjeto` |
| emparejar | `hallados` = términos del léxico presentes en ese conjunto | `coincideVocabulario` |

**Un término del léxico se empareja como unigrama exacto o bigrama exacto.**
No es `includes()`, no hay stemming, no hay plurales implícitos.

### 1.2 · Las tres consecuencias que cambian la propuesta

**(a) Singular y plural son términos DISTINTOS.** `ANDEN` y `ANDENES` son dos
tokens sin relación para el emparejador. Un término propuesto en singular deja
fuera todos los objetos que lo escriben en plural — y los objetos de SECOP
suelen estar en plural («construcción de andenes», «suministro de pozos
sépticos»). Por eso acá cada grupo se mide variante por variante: proponer solo
la forma de la hipótesis sería proponer un término que recupera menos de lo que
su nombre sugiere.

**(b) Los bigramas se arman DESPUÉS de filtrar, así que cruzan palabras
cortas.** «red **de** media tensión» → las palabras de ≤3 letras se descartan
(`RED`, `DE`), quedan `[MEDIA, TENSION]`, y el bigrama resultante es
`MEDIA TENSION`. Esto es favorable: frases como `POZO SEPTICO` o
`PLANTA ELECTRICA` funcionan aunque el objeto lleve preposiciones en medio. Y
tiene un límite: una palabra de menos de 4 letras **no se puede añadir nunca**
como término, porque el tokenizador no la produce.

**(c) Un bigrama nuevo también DESACTIVA los negativos.** La regla real:

> Un negativo bloquea **solo si ningún término fuerte —de varias palabras—
> coincidió.**

Está así desde que medir recall destapó un objeto con cuatro términos buenos
vetado por una sola palabra. El costo medido entonces fue de un proceso al año.
Pero significa que **cada bigrama que se añada le quita poder de veto a
`SOFTWARE` y a cualquier negativo futuro** en los objetos donde coincida. No es
razón para no añadirlos; es razón para no añadir bigramas genéricos
(`REALIZAR MANTENIMIENTO`, `SUMINISTRO INSTALACION`) que coincidirían en medio
mundo y dejarían los negativos sin efecto.

### 1.3 · Dónde vive y qué hace falta para cambiarlo

El léxico es un **criterio versionado**, no una constante: vive en
`configuracion/vocabulario_neg` y el módulo degrada al léxico empaquetado si el
documento falta, diciendo cuál usó (`versionVocabularioVigente`). Cambiarlo es:

1. editar `functions/scripts/vocabulario-neg-v1.2.json` (fuente única: el
   módulo lo importa, no lo copia),
2. subir `VOCABULARIO_NEG_VERSION`,
3. sembrar el documento, y
4. **re-desplegar el codebase `radar`**, porque el léxico viaja en ese bundle.

No necesita regla nueva de Firestore: el match genérico
`configuracion/{docId}` ya cubre lectura y escritura.

---

## 2 · De dónde sale la hipótesis, y qué tan gruesa es la muestra

La instrucción parte del dry-run del acto **1b** —«retirar lo que el léxico ya
no reconoce»— corrido sobre la colección real: **396 documentos del radar, 143
a retirar, 253 que siguen calificando.**

**Verifiqué la premisa título por título**, no la di por buena. Se sostiene:
subestación eléctrica, red de media tensión, torres autosoportadas y de
comunicaciones, mano de obra con cuadrillas para el CACOM-3, pavimentación,
andenes, alcantarillado, plaza de mercado, pozos sépticos — todos están en los
143. Una corrección:

- **«línea de vida» aparece 0 veces.** El título que la motivó dice *«torres
  autosoportada … incluye puntos de ancla»*: la hipótesis parafraseó. No es
  razón para descartar el término, pero sí para no contarlo como evidencia.

### 2.1 · Dos límites de esta muestra, dichos antes de usarla

- **126 de los 143 títulos están truncados a 120 caracteres** por el propio
  dry-run (es el `objeto.slice(0, 120)` del volcado). Cualquier conteo hecho
  sobre ellos es un **piso**, no una medición. Por eso la medición de verdad va
  contra el dataset completo, con el objeto íntegro.
- **La muestra es de 1 a 3 títulos por categoría.** La hipótesis es una
  observación razonable sobre un puñado de casos, no una frecuencia. Es
  exactamente lo que la instrucción pide corregir con dato.

### 2.2 · El tamaño real de lo que está en juego en el 1b

Cruzando los 143 contra **todos** los positivos de la hipótesis a la vez
(subcadena, o sea generoso, y sobre texto truncado, o sea un piso):

| | n | |
|---|---|---|
| títulos que **algún** positivo tocaría | **34** de 143 | 23,8 % |
| títulos que **siguen siendo retiro** | **109** de 143 | 76,2 % |

Y los 109 tienen razón de ser retiro. Agrupados por el motivo:

| motivo | n |
|---|---|
| extintores / red contraincendios | 8 |
| fumigación, plagas, roedores | 7 |
| cómputo / hardware / impresoras | 6 |
| salud (médico, hospital, fisioterapia, instrumental) | 5 |
| laboratorio / calibración / metrología | 5 |
| cortinas / dotación / mobiliario | 5 |
| aire acondicionado / refrigeración | 4 |
| interventoría / consultoría / estudios y diseños | 4 |
| vehículos / maquinaria | 3 |
| vigilancia / seguridad | 3 |
| ascensores | 2 |
| otros (capacitación, papelería, aeronaves, aseo) | 4 |

**Conclusión de encuadre:** la expansión del léxico **no revierte el 1b**. Le
recupera alrededor de un cuarto. El 1b sigue siendo un acto que vale correr.

---

## 3 · El método, y por qué da números que el radar puede reproducir

### 3.1 · El criterio real decide, yo no reimplemento nada

La medición corre en `scripts/sigp/vocabulario-expansion.pozo.ts` y la pregunta
no se le hace al término sino **al pipeline completo**:

```
base    = ingerirSecop(filas)                                → qué entra HOY
con T   = ingerirSecop(filas, { terminos: [...v1.1, T] })     → qué entra con T
nuevos  = (con T) \ base
```

Para los negativos, al revés: `perdidos = base \ (con N)`. Así la regla de
bloqueo, el colapso por proceso y el piso de código quedan **incluidos sin que
yo los escriba**. Reimplementar el clasificador es el defecto conocido «A.2b».

Los tokens se buscan con `terminosDelObjeto()`, el tokenizador del propio
léxico, no con `includes()`: medir con subcadenas daría números que el radar
nunca reproduciría.

### 3.2 · La etiqueta señal/ruido no es mi lectura del título

«Señal vs ruido» leído a ojo es mi opinión con cara de medición. La etiqueta de
este documento es objetiva y de dos fuentes que no controlo:

- **la clase UNSPSC** que la entidad le puso al proceso
  (`codigo_principal_de_categoria`, 6 dígitos tras el `V1.`), contra
- **las 431 clases del RUP de NEG** (certificado de la Cámara de Comercio,
  corte 31/12/2025), ahora en `scripts/sigp/rup-clases-neg.ts`.

Tres columnas, no dos:

| columna | significa |
|---|---|
| **RUP** | el proceso tiene clase y está **dentro** del RUP de NEG → señal |
| **fuera** | tiene clase y está **fuera** del RUP → ruido |
| **sinCod** | **no trae código.** Ni señal ni ruido: es justo el caso que justifica que exista un léxico, y contarlo a favor o en contra sería inventar |

La columna `sinCod` es la que no se puede resolver con esta medición, y se
declara en vez de taparse.

### 3.3 · La ventana y el denominador

| | |
|---|---|
| dataset | `p6dx-8zbt` (datos abiertos, sin credenciales) |
| ventana | publicación **2025-12-09 → 2026-12-09**, fija para que la corrida sea reproducible |
| filtro | `modo: 'radar'` — territorio + modalidades, **sin** filtro de familia: es literalmente lo que el radar ve, incluido lo `UNSPECIFIED` |
| filas cosechadas | **44.867** (paginadas y verificadas con `verificarCosecha`) |
| procesos que **entran hoy** con v1.1 | **6.366** |

### 3.4 · Dos defectos míos que corregí, y que habrían pasado por hallazgos

Se dejan dichos porque los dos producían números creíbles y falsos:

- **El prefijo `V1.`.** Extraía la clase quitando «lo que no sea dígito» de
  `V1.43222903`, y el `1` de `V1` se colaba: salía `143222`, que no existe. La
  corrida reportó **«clase en RUP: 0» de 6.366 procesos** — con cara de
  hallazgo fuerte. Se corta el prefijo, no se filtra. (Verificado que
  `rup-cruce.pozo.ts`, ya mergeado, lo hace bien: los números de la §10 de
  `areas-de-interes-secop.md` no están afectados.)
- **El piso de $20M no está en `ingerirSecop`.** Es un piso de **nacimiento** y
  lo aplica `planearEscritura`. Sin esa columna, «este término recupera 40
  procesos» puede significar 40 que de todos modos no nacen. Importa acá más
  que en otras mediciones porque los candidatos son obra municipal pequeña
  —andenes, pozos sépticos, pintura—, justo la que cae bajo el piso.

---

## 4 · El mecanismo decide en TRES ramas, y el léxico solo manda en una

Esto no estaba en la instrucción y es la llave de todo lo que sigue. En
`clasificarProceso` (`src/utils/sigp/secopMapeo.ts:775-815`) el veredicto sale
así:

| la fila trae | veredicto | ¿manda el léxico? |
|---|---|---|
| **código en las familias del radar** (`V1.7210/7215/8110`) o en una clase con adjudicación probada | **`si`** | **No.** El texto es irrelevante. Hay una señal con nombre propio para eso: `codigo_en_clase_sin_texto`, documentada como «los de ferretería pura, que entran por evidencia» |
| **código FUERA de esas familias** | **`no`** | **No.** Y el campo `descartado_con_texto_coincidente` existe justamente para registrar que el texto **sí** coincidió y se descartó igual |
| **sin código utilizable** | `probable` si el texto coincide | **Sí. Única rama donde el léxico decide algo** |

De aquí salen tres consecuencias que ninguna lista de términos puede esquivar:

1. **Un término nuevo solo puede recuperar procesos SIN CÓDIGO.** Los que
   tienen código ya están decididos por el código.
2. **Un negativo nuevo solo puede quitar procesos SIN CÓDIGO**, por lo mismo.
3. **El hueco grande no es del léxico.** En esta ventana hay **9.676 procesos
   que no entran y cuya clase SÍ está en el RUP de NEG** — pero traen código
   fuera de las tres familias del radar, así que su veredicto es `no` pase lo
   que pase. Ese hueco es el del **filtro de familia**, la pregunta de la
   instrucción 19, y **ningún término del léxico lo toca.**

### 4.1 · Lo que esto le hace a la hipótesis

La hipótesis de la instrucción nace de 143 títulos que el 1b va a retirar, y
asume que el léxico los rechazó por ser estrecho. Medido, el léxico v1.1 ya es
**preciso**: de los 6.366 procesos que entran hoy, **6.126 tienen clase en el
RUP de NEG** (96,2 %), 210 quedan fuera y 30 no traen código.

---

## 5 · POSITIVOS medidos — qué recuperaría cada variante

Columnas: **NUEVOS** = procesos que entrarían y hoy no entran, por el pipeline
real · **RUP / fuera / sinCod** = etiqueta objetiva por clase UNSPSC · **<$20M**
= de los nuevos, cuántos quedan bajo el piso y por tanto no nacerían.

| grupo | variante | NUEVOS | RUP | fuera | sinCod |
|---|---|---|---|---|---|
| mano de obra | `MANO OBRA` [fuerte] | **8** | 0 | 0 | 8 |
| aeropuerto *(ambiguo)* | `AEROPUERTOS` | **4** | 0 | 0 | 4 |
| aeropuerto *(ambiguo)* | `AEROPUERTO` | **2** | 0 | 0 | 2 |
| subestación | `SUBESTACION` | 1 | 0 | 0 | 1 |
| planta eléctrica | `PLANTAS ELECTRICAS` [f] · `ELECTRICA` · `ELECTRICAS` | 1 c/u | 0 | 0 | 1 |
| fotovoltaico | `FOTOVOLTAICA` | 1 | 0 | 0 | 1 |
| torre | `TORRES` · `AUTOSOPORTADA` | 1 c/u | 0 | 0 | 1 |
| línea de vida | `LINEA VIDA` [f] | 1 | 0 | 0 | 1 |
| pavimentación | `PAVIMENTACION` | 1 | 0 | 0 | 1 |
| alcantarillado | `ALCANTARILLADO` | 1 | 0 | 0 | 1 |
| cerramiento | `CERRAMIENTO` | 1 | 0 | 0 | 1 |
| escenario deportivo | `ESCENARIO DEPORTIVO` [f] | 1 | 0 | 0 | 1 |
| pintura | `PINTURA` | 1 | 0 | 0 | 1 |
| vidrio | `VIDRIO` | 1 | 0 | 0 | 1 |
| bombeo | `BOMBAS` | 1 | 0 | 0 | 1 |
| ascensores *(ambiguo)* | `ASCENSORES` | 1 | 0 | 0 | 1 |

**Cero recuperación medida** (el token existe en el corpus y aun así no añade
ningún proceso): `SUBESTACIONES` · `MEDIA TENSION` · `BAJA TENSION` · `TENSION`
· `PLANTA ELECTRICA` · `REDES ELECTRICAS` · `ELECTRICO` · `ELECTRICOS` ·
`FOTOVOLTAICO` · `SOLAR` · `PANELES SOLARES` · `TORRE` · `AUTOSOPORTADAS` ·
`LINEAS VIDA` · `PAVIMENTO` · `ANDEN` · `ANDENES` · `ALCANTARILLADOS` ·
`POZO SEPTICO` · `POZOS SEPTICOS` · `SEPTICO` · `SEPTICOS` · `CERRAMIENTOS` ·
`DEMOLICION` · `DEMOLICIONES` · `POLIDEPORTIVO` · `CANCHA` · `CANCHAS` ·
`ESCENARIOS DEPORTIVOS` · `PLAZA MERCADO` · `PLAZAS MERCADO` · `PINTURAS` ·
`CARPINTERIA` · `VIDRIOS` · `ALUMINIO` · `PISO` · `PISOS` · `PASAMANOS` ·
`BARANDA` · `CUADRILLA` · `CUADRILLAS` · `BOMBEO` · `BOMBA AGUA`.

**Token inexistente en la ventana** (no se puede medir, y añadirlo no haría
nada hoy): `RED ELECTRICA` · `REPAVIMENTACION` · `POLIDEPORTIVOS` ·
`CARPINTERIAS` · `BARANDAS` · `CORTINA`.

> ### Lo que dice esta tabla, en una línea
> **Toda la hipótesis de positivos junta recupera menos de 30 procesos en un
> año, y ninguno tiene clase en el RUP porque ninguno trae código.** No es que
> la hipótesis esté mal leída: es que los procesos que nombra **ya entran por
> código**, y el léxico no era lo que los frenaba.

---

## 6 · NEGATIVOS medidos — y la pregunta de la tarea 4

| negativo | QUITA | de esos, clase en RUP |
|---|---|---|
| `HOSPITAL` | 1 | 0 |
| **los otros 31** | **0** | 0 |

Los 31 restantes —`HARDWARE`, `COMPUTO`, `COMPUTADOR(ES)`, `IMPRESORA(S)`,
`LABORATORIO(S)`, `CALIBRACION`, `MEDICO(S)`, `URGENCIAS`, `FISIOTERAPIA`,
`INSTRUMENTAL`, `FUMIGACION`, `PLAGAS`, `ROEDORES`, `DESRATIZACION`,
`VEHICULO(S)`, `AUTOMOTOR`, `MONTACARGA(S)`, `APILADOR`, `MAQUINARIA PESADA`,
`AERONAVE(S)`, `INVENTARIO`, `CAPACITACION`, `FORMACION`, `CORTINAS`— **no
quitan ningún proceso.** `CORTINA` en singular no existe en la ventana.

**Respuesta a la tarea 4 (¿un negativo borraría trabajo de NEG?):** medido,
**ninguno borra trabajo con clase en el RUP** — el riesgo es cero. Pero el
beneficio también: por la rama 2 del §4, un negativo solo puede actuar sobre
procesos sin código, y el ruido que la hipótesis nombra (cómputo, salud,
plagas, vehículos) **entra con su código UNSPSC** y por eso el radar ya lo
descarta sin ayuda del negativo. **Añadir estos 32 negativos no cambiaría
nada**, y cada uno añadido sí tiene un costo: ensucia el criterio y, como los
negativos solo bloquean cuando ningún término fuerte coincidió, interactúan de
forma difícil de razonar con los bigramas.

Sobre el caso que la instrucción marca explícitamente —«aeropuerto aparece en
ruido, pero mantenimiento de pista/plataforma **es** obra civil de NEG»—: la
preocupación está bien fundada y la medición la respalda **en el sentido
contrario al temido**. `AEROPUERTO`/`AEROPUERTOS` como **positivos** suman
**6 procesos**; como negativo no hay nada que medir porque no se propuso así.
No se incluye ni como positivo ni como negativo sin que Giovanny decida: va en
los ambiguos.

---

## 7 · AMBIGUOS — medidos y marcados, no decididos

| grupo | lo que recuperaría si se añade | para decidir |
|---|---|---|
| **aeropuerto** | `AEROPUERTOS` 4 · `AEROPUERTO` 2 | el único con volumen. Obra civil en pista/plataforma sí es de NEG; equipos aeronáuticos no. El léxico no distingue uno de otro |
| **ascensores** | `ASCENSORES` 1 | ⬜ |
| aire acondicionado / HVAC | 0 | nada que ganar hoy |
| CCTV / control de acceso / alarmas | 0 | nada que ganar hoy |
| extintores / contraincendios | 0 | nada que ganar hoy |
| interventoría | 0 | nada que ganar hoy |
| consultoría / estudios y diseños | 0 | nada que ganar hoy |
| señalización vial | 0 | nada que ganar hoy |

Seis de los ocho ambiguos **no requieren decisión**: añadirlos o no es
indiferente en esta ventana. Quedan dos con algo en juego, y uno solo con
volumen real: **aeropuerto**.

---

## 8 · ⚠ EL HALLAZGO CENTRAL: el 1b retira con un criterio que la ingesta nunca usó

Esto no lo pedía la instrucción. Apareció porque los conteos del §5 eran
absurdamente pequeños y había que explicar por qué.

### 8.1 · Las dos líneas de código

**La ingesta** admite por **código O texto** (`secopMapeo.ts:775-815`, §4).

**El acto 1b** decide el retiro con **una sola expresión**
(`functions-radar/actos/1b-ruido-lexico.ts:53`):

```ts
objeto => coincideVocabulario(objeto).coincide
```

El léxico a secas, sobre el texto libre. **No mira `origen_codigo`, ni la
señal con la que el documento entró, ni la familia.** Así que la ingesta
admite por «código O texto» y el 1b retira por «no texto». Todo documento que
entró **legítimamente por código** y cuyo texto libre no pega cae en esa
grieta.

### 8.2 · El tamaño de la grieta, medido en la ventana del radar

| | procesos |
|---|---|
| entran hoy | **6.366** |
| ↳ por **CÓDIGO** (`codigo_en_familia` 6.164 · `codigo_en_clase_sin_texto` 112 · `codigo_en_clase_con_texto` 60) | **6.336** |
| ↳ por **TEXTO**, única rama del léxico (`texto_coincide`) | **30** |

| ⚠ | procesos |
|---|---|
| entraron por código y **el léxico NO los reconoce** → **caen en la grieta** | **4.017** |
| de esos, **clase EN el RUP de NEG** → trabajo para el que NEG está habilitada | **3.855** |
| fuera del RUP | 162 |
| bajo el piso de $20M (no nacerían de todos modos) | 823 |

> #### ⚠ Qué es y qué NO es el 4.017 — leer antes de citarlo
> Es el **alcance del criterio sobre la ventana**: de los procesos que el radar
> admite por código en un año, cuántos **fallarían** la pregunta que el 1b
> hace. **No es** lo que el 1b borraría hoy: el acto solo toca documentos que
> estén en la colección, en estado `detectada` y **sin huella de persona**
> (`planRetirarPorLexico`, `actosRadar.ts:305-312` — lo que avanzó de estado
> cuenta como `fuera_de_juego` y lo que tiene trabajo humano como `intocable`).
> Por eso el dry-run de hoy da **143** y no 4.017: 143 es lo que hay en la
> colección cumpliendo esas condiciones.
>
> El 4.017 es la **tasa** a la que la grieta produce retiros indebidos a medida
> que la colección se llena. Es la cifra para decidir el criterio; 143 es la
> cifra para decidir la corrida de mañana.

### 8.3 · La proporción, que es el argumento entero

| | procesos / año |
|---|---|
| lo que **toda** la hipótesis de positivos recuperaría | **< 30** |
| lo que los 32 negativos propuestos quitarían | **1** |
| lo que la grieta del 1b retira, siendo trabajo con clase en el RUP | **3.855** |

**Expandir el léxico es tratar el síntoma por el lado de menor efecto, y por un
factor de ~130.** Y no por poco margen de medición: la rama de texto admite
**30 procesos en todo el año**, así que 30 es el techo absoluto de lo que
cualquier lista de términos puede mover en la admisión.

Los 143 títulos del dry-run no son «lo que el léxico no supo reconocer». Son
**lo que entró por código y el 1b va a retirar por texto** — que es por lo que
la lista se lee tan convincente: subestación eléctrica, media tensión, torres,
pavimentación, andenes. Todos traen su código UNSPSC en orden.

### 8.4 · Lo que NO estoy diciendo, y lo que queda para decidir

No estoy diciendo que el 1b esté mal concebido. El motivo `RUIDO_LEXICO`
describe un defecto real —documentos que el radar creó cuando su criterio era
más laxo— y para los documentos **sin código** el criterio del 1b es
exactamente el correcto: el léxico es lo único que los sostenía.

Lo que está sin resolver es que el 1b **aplica ese criterio también a los que
nunca dependieron del léxico**. Las formas de cerrarlo son al menos tres y
**no es mi decisión cuál** — es cambio de código en un acto ya mergeado, con
efecto sobre datos de producción:

1. **Que el 1b pregunte lo mismo que la ingesta**: retirar solo si el proceso
   no entraría hoy ni por código ni por texto. Es la más fiel al nombre del
   motivo («lo que el criterio vigente ya no reconoce»).
2. **Que el 1b se limite a los que entraron por texto**: retirar solo cuando la
   señal con que nació fue `texto_coincide`. La más conservadora. **Es
   implementable**: el documento persiste `senal` (`types/sigp/licitacion.ts:320`),
   así que el acto puede leerla sin recalcular nada.
3. **Dejar el 1b como está** y aceptar que su criterio es más estrecho a
   propósito. Entonces el retiro de los 3.855 es una decisión de negocio, no un
   defecto — pero debería decirse así, y hoy el acto no lo dice.

⚠ **Mientras esto no se decida, el 1b no debería correrse con `--apply`.** El
dry-run de los 143 es la punta de los 4.017; y el acto **no tiene rollback**
(§ROLLBACK de `docs/sesion-propietario.md`: las escrituras son campo por campo,
sin valores previos guardados y sin acto inverso).

---

## 8-bis · Lo que la hipótesis no vio — buscado donde el léxico sí decide

La instrucción dice «no la des por buena: corrígela con dato», y calificar sus
24 grupos solo responde por lo que alguien ya pensó. Así que busqué candidatos
**derivados**, no adivinados.

**Primero hubo que corregir dónde buscar.** El sitio obvio —procesos que no
entran y cuya clase sí está en el RUP— son 9.676 y el número impone, pero es el
hueco **equivocado**: traen código fuera de las familias del radar y su
veredicto es `no` pase lo que pase (§4, rama 2). Ningún término los recupera.

El léxico decide en un solo lugar, y ahí el universo entero es pequeño:

| | procesos / año |
|---|---|
| sin código y **entran** (el léxico los reconoce) | **30** |
| sin código y **no entran** ← *todo lo que un término nuevo podría recuperar* | **160** |

**160 procesos es el techo de la expansión del léxico**, para toda la lista de
términos posible, no solo para la hipótesis.

### Y dentro de esos 160 no hay un buen término escondido

Los tokens más frecuentes entre los 160, descartando los ya propuestos y los
que ya están en v1.1:

| token | procesos |
|---|---|
| `SERVICIOS` | 49 |
| `MUNICIPIO` | 46 |
| `MANTENIMIENTO` | 45 |
| `PRESTACION` | 40 |
| `SERVICIO` | 30 |
| `PRESTACION SERVICIOS` [fuerte] | 29 |
| `PREVENTIVO` · `CORRECTIVO` | 25 c/u |
| `PREVENTIVO CORRECTIVO` [fuerte] | 24 |
| `ADQUISICION` | 23 |
| `MANTENIMIENTO PREVENTIVO` [fuerte] | 21 |
| `CUNDINAMARCA` | 20 |
| `SUMINISTRO` | 19 |

**Son exactamente las palabras que un léxico no puede tener.** `SERVICIOS`,
`PRESTACION`, `MUNICIPIO`, `ADQUISICION`, `CONTRATAR` aparecen en el objeto de
casi cualquier proceso estatal: añadirlas convertiría el léxico en un «sí» a
todo. Y `PRESTACION SERVICIOS` o `MANTENIMIENTO PREVENTIVO`, al ser bigramas,
serían además términos **fuertes** que desactivarían los negativos (§1.2c)
—`MANTENIMIENTO PREVENTIVO DE EQUIPOS DE CÓMPUTO` entraría y ningún negativo
podría pararlo—.

No hay etiqueta objetiva posible para esta tabla, y por eso es una lista **para
mirar** y no una propuesta: sin código no hay clase que cruzar contra el RUP.
Decir «señal» o «ruido» acá sería mi lectura de los títulos disfrazada de
medición.

> **El cierre del argumento.** No es que la hipótesis haya elegido mal los
> términos. Es que **no existe una lista de términos que resuelva esto**: el
> universo completo donde el léxico puede actuar son 160 procesos al año, y lo
> que hay dentro son palabras demasiado genéricas para usarse. El problema vive
> en otro lado (§8).

---

## 9 · LISTA FINAL PROPUESTA

La instrucción pide «positivos a añadir y negativos a añadir, cada uno con su
conteo y su señal/ruido medidos». Medido, la respuesta honesta es corta.

### 9.1 · Positivos — propuesta: añadir SOLO los que mueven algo

| término | forma exacta a añadir | recupera | nota |
|---|---|---|---|
| mano de obra | `MANO OBRA` *(bigrama)* | 8 | el único con volumen; ⚠ es un bigrama, o sea término **fuerte**: también derrotaría a los negativos donde coincida |
| subestación | `SUBESTACION` | 1 | |
| planta eléctrica | `PLANTAS ELECTRICAS` | 1 | |
| línea de vida | `LINEA VIDA` *(bigrama)* | 1 | fuerte |
| pavimentación | `PAVIMENTACION` | 1 | |
| alcantarillado | `ALCANTARILLADO` | 1 | |
| cerramiento | `CERRAMIENTO` | 1 | |
| escenario deportivo | `ESCENARIO DEPORTIVO` *(bigrama)* | 1 | fuerte |
| pintura | `PINTURA` | 1 | |
| torres | `TORRES` + `AUTOSOPORTADA` | 1 + 1 | |
| fotovoltaica | `FOTOVOLTAICA` | 1 | |
| vidrio | `VIDRIO` | 1 | |
| bombas | `BOMBAS` | 1 | |

**Total: ~20 procesos al año.** Si se añaden, hay que añadir **las variantes
plurales y singulares que se quieran cubrir, una por una** (§1.2a): escribir
«ANDÉN» no cubre «ANDENES».

**Propuesta alternativa, y la que yo recomendaría:** **no añadir ninguno
todavía.** No porque estén mal elegidos, sino porque:

- el efecto total (~20 procesos/año, ninguno con clase en el RUP porque ninguno
  trae código) no justifica mover un criterio versionado que exige
  **re-desplegar el codebase `radar`** (§1.3);
- la razón por la que se propusieron —los 143 del 1b— **no se arregla con
  esto** (§8), y aplicarlo dejaría la sensación de haberlo arreglado;
- y el orden correcto es decidir primero el criterio del 1b, porque si se
  adopta la opción 1 del §8.4 la lista de términos deja de ser necesaria para
  este problema.

### 9.2 · Negativos — propuesta: NO añadir ninguno

Los 32 propuestos quitan **1 proceso en total** (§6). Riesgo medido: cero.
Beneficio medido: cero. Costo: ensuciar un criterio versionado e introducir 32
interacciones nuevas con la regla de «el término fuerte derrota al negativo».

### 9.3 · Ambiguos — para que Giovanny decida (§7)

Seis de los ocho son **indiferentes** en esta ventana (recuperan 0). Quedan:

- ⬜ **aeropuerto** — `AEROPUERTO` + `AEROPUERTOS` = **6 procesos**. El léxico
  no distingue obra civil en pista/plataforma (sí es de NEG) de equipos
  aeronáuticos (no lo es). **Decisión de Giovanny.**
- ⬜ **ascensores** — `ASCENSORES` = 1 proceso. **Decisión de Giovanny.**

---

## 10 · Lo que esta medición NO puede decir

- **De los procesos sin código, nada objetivo sobre señal/ruido.** Sin clase
  UNSPSC no hay nada que cruzar contra el RUP. Y es justo la población donde el
  léxico manda — límite irreducible del método, no omisión.
- **Nada sobre el valor de los procesos**, más allá de si cruzan el piso de
  $20M. `precio_base` trae ceros y negativos (trampa conocida).
- **Nada sobre una ventana distinta.** Todo está medido sobre publicación
  2025-12-09 → 2026-12-09. El léxico que sirve para un año puede no servir para
  otro; por eso la ventana está fija en el script y se declara acá.
- **Nada sobre si el RUP de NEG es el alcance correcto.** Se usa como etiqueta
  porque es el dato más objetivo disponible, no porque sea la verdad sobre lo
  que NEG puede hacer. Las 431 clases salen del certificado de la CCB con corte
  31/12/2025, y la expansión del RUP es una pregunta abierta aparte.

---

## 11 · Cómo volver a correr esto

```powershell
npx vitest run --config vitest.vocabulario.config.ts
```

Sin credenciales: el dataset `p6dx-8zbt` es abierto. Con
`SECOP_APP_TOKEN` en el ambiente usa el token (sube el límite de la API); sin
él también corre. Tarda unos minutos: cosecha 44.867 filas y corre la ingesta
real una vez por término candidato.

El script es `scripts/sigp/vocabulario-expansion.pozo.ts` y **no entra en
`npm test`** (convención `*.pozo.ts`: mide contra la red, no es un test de
regresión). Las 431 clases del RUP viven en `scripts/sigp/rup-clases-neg.ts`,
compartidas con `rup-cruce.pozo.ts` — antes estaban duplicadas en el segundo y
dos copias podían separarse sin que nada avisara.
