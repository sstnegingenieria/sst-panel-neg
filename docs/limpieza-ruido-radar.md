# Limpieza del ruido del Radar — aire acondicionado, ascensores, extintores y «ya no alcanza»

**Esto es una medición para decidir, no una decisión.** No cambia el radar, no
toca `src/`, no despliega y no lee la colección viva. Giovanny decide el
alcance; este documento dice qué cuesta cada forma de hacerlo.

Medición: `scripts/sigp/limpieza-ruido.pozo.ts`
(`npx vitest run --config vitest.limpieza-ruido.config.ts`). Sale solo al feed
público de SECOP II (dataset `p6dx-8zbt`), sin ninguna credencial.

**Parámetros (los de siempre).** Publicación **2025-12-09 → 2026-12-09**
(365 días, la misma ventana de `docs/limpieza-puerta-clases.md`, para poder
comparar), las 4 modalidades de `MODALIDADES_INGESTA`, el territorio de
`DEPARTAMENTOS_INGESTA` (hoy Bogotá, Cundinamarca, Boyacá y Antioquia), piso de
$20 M, 4 horas útiles por día, léxico v1.1. Cosecha completa: **45.271 filas,
45.268 procesos**; el criterio real (`ingerirSecop`) deja **6.995 persistibles**
(`sí` + `probable`) en 4.994 contratos; **5.929** de ellos están sobre el piso
(los que nacerían).

**Dos unidades, siempre.** «Proceso» es una fila de `id_del_proceso`.
«Contrato» agrupa por entidad + `referencia_del_proceso` cortada en el primer
`" ("`, porque el origen acumula las fases entre paréntesis y un mismo contrato
aparece como varios procesos. Donde no se dice otra cosa, las cifras son sobre
los 6.995 persistibles; el «sobre piso» se da aparte.

---

## 0 · Lo que hay que saber antes de leer las cifras

1. **Los negativos no se consultan cuando el proceso entra por código de
   familia.** En `clasificarProceso`, si el código principal es de una familia
   del RUP el veredicto es `sí` y la rama no mira `bloqueado_por`. Los
   negativos solo tienen efecto en las otras dos vías: el rescate por código
   secundario y el texto solo. De los 6.995 persistibles, **6.255 (89 %) entran
   por familia, 180 por clase/código, 558 por secundario y 2 por texto**. La
   inmensa mayoría de lo que ensucia el radar está en la vía donde un negativo
   no puede nada.
2. **No existe mecanismo de exclusión de clases ni de códigos.**
   `CLASES_EXCLUIDAS_NEG` tiene 0 ocurrencias en `main`. Cualquier veto que
   alcance lo que entra por familia es construcción nueva, no un ajuste de
   lista.
3. **La asimetría del negativo** (`coincideVocabulario`): un negativo bloquea
   **solo si ningún término fuerte —de varias palabras— coincidió**. Hoy el
   único negativo es `SOFTWARE`. Esto vale para la vía de texto y la del
   secundario; no para la de familia (punto 1).
4. **El muro de las 4 letras.** `terminosDelObjeto` descarta palabras de menos
   de 4 letras antes de armar bigramas. `ASCENSOR`, `EXTINTOR`, `HVAC`, `AIRE`
   caben; `UPS` (3) no puede ser término ni negativo, y «recarga de
   extintores» solo existe como el bigrama `RECARGA EXTINTORES` (el «de» se
   filtra).

---

## 1 · Sacar el aire acondicionado del alcance

### 1.1 · La pista de la familia 7215 era solo una parte de la verdad

La hipótesis de partida era «el AC entra porque `V1.7215` es familia y el HVAC
`721512` cae dentro, aunque `docs/areas-de-interes-secop.md` lo juzgó “no”».
**Eso es cierto pero explica el 23 % del problema, no el grueso.** Leyendo los
objetos con palabras completas (`AIRE ACONDICIONADO`, `HVAC`, `CLIMATIZACION`,
`CHILLER`, `SPLIT`, `REFRIGERACION`; ver «Método» abajo):

| | procesos | contratos | presupuesto | sobre piso |
|---|---|---|---|---|
| objeto con AC inequívoco | **255** | **217** | $40.362 M | 184 |
| lectura amplia (suma frío, ventilación mecánica, calefacción) | 267 | 227 | $41.940 M | 193 |

**Por qué puerta entra el AC inequívoco:**

| puerta | procesos |
|---|---|
| código principal en familia `7210` | **177** (69 %) |
| código principal en familia `7215` | 59 (23 %) |
| código `4010` (equipo de refrigeración; entra por **secundario + texto**) | 11 |
| familia `8110` | 5 |
| otras / sin clasificar por familia | 3 |

Por señal: 252 `codigo_en_familia` y 15 `codigo_en_secundarios` (sobre la lectura
amplia). **La puerta dominante es el código `72101511`** (clase `721015`):
tiene 161 persistibles y **143 son AC inequívoco (89 %)**. Es, en la práctica,
un código «de AC» metido en la familia 7210. Después vienen `72151207` (35
persistibles, 20 con AC) y `72151200` (24, 12 con AC), ambos de la clase
`721512`, y `40101701` (12, 11 con AC), que entra por secundario.

La clase `721512` completa tiene 62 persistibles, 32 con AC inequívoco; quitar
solo esa clase sacaría **a lo sumo el 13 %** del AC. El juicio «no» de
`areas-de-interes-secop.md` sobre `721512` es correcto, pero esa clase no es
donde está el ruido.

### 1.2 · Las formas de quitarlo, con su costo

Todas se simulan con el clasificador real (`clasificarProceso` con el código
sustituido, o `ingerirSecop` con otra lista de negativos).

| forma | sale del Radar | del AC inequívoco que se va | daño colateral |
|---|---|---|---|
| **B. quitar la familia 7215 entera** (la lectura literal de la pista) | 1.285 procesos · 1.064 contratos · $501.376 M | 58 de 255 (23 %) | **1.227 procesos sin AC: 95,5 % de lo que sale es trabajo que no es AC** |
| **A. quitar la clase 721512** | 43 procesos · 35 contratos · $6.066 M (otros 19 reentran por secundario + texto) | 32 de 255 (13 %) | 11 sin AC; ver §1.3 |
| **C. añadir negativos de AC a `NEGATIVOS_NEG`** (`AIRE ACONDICIONADO`, `HVAC`, `CLIMATIZACION`, …) | 10 procesos · $7.921 M | **10 de 255 (4 %)**; **245 siguen dentro** (241 por familia, 4 por secundario) | 0 |
| **código `72101511`** (veto por código de 8 dígitos) | 161 procesos · 151 contratos · $15.448 M (108 sobre piso) | 143 de 255 (56 %) | 18 sin lenguaje de AC, **3 leídos como trabajo real de NEG** |
| código `72101511` + `72151207` | 196 · 174 contratos · $20.807 M | 163 (64 %) | 33 sin AC, 5 de NEG real |
| códigos `72101511`, `72151207`, `72151200`, `40101701` | 232 · 209 contratos · $29.270 M (162 sobre piso) | 186 (73 %) | 46 sin AC, **15 leídos como trabajo real de NEG ($4.796 M)** |
| **D. veto por objeto sobre cualquier puerta** (mecanismo nuevo) | 255 · 217 contratos · $40.362 M | 255 (100 %) | ver §1.3: **35 son mixtos** |

Lectura de la tabla:

- **Quitar «7215» no sirve** y la cifra lo dice sin ambigüedad: de cada 100
  procesos que se irían, 95 son trabajo que no es AC (eléctrico, albañilería,
  pintura, pisos, sistemas de distribución), el corazón de la familia.
- **Los negativos, tal como existen, no sirven para el AC**: la vía por la que
  entra (familia) no los consulta. El 96 % del AC se queda.
- **El veto por código de 8 dígitos es el único que es a la vez fino y
  alcanza la puerta dominante.** Solo con `72101511` se va más de la mitad del
  AC con 3 casos colaterales de trabajo real. Cuanto más se amplía la lista
  hacia la clase `721512`, el costo colateral crece rápido (de 3 a 15) porque
  esa clase tiene obra civil y eléctrica codificada con ella (§1.3).
- **El veto por objeto (D)** es el único que llega al 100 % pero se lleva los
  mixtos de §1.3.

### 1.3 · Daño colateral leído objeto por objeto

**(a) Dentro del AC inequívoco: los mixtos.** De los 255, **35 procesos
(25 contratos, $19.065 M) no son AC puro**: son mantenimiento o instalación de
AC *junto con* trabajo eléctrico, civil, hidráulico o de infraestructura. Los
leí uno por uno; son juicio mío y sus ids están en el script
(`MIXTOS_AC`). Los casos típicos:

- «mantenimiento de plantas eléctricas, aires acondicionados, cuartos fríos,
  UPS y paneles solares»;
- «mantenimiento de los sistemas de energía, aires acondicionados, UPS,
  sistemas electromecánicos industriales» del aeropuerto (3 procesos);
- «mejoramiento y adecuación de la infraestructura física, eléctrica, fibra
  óptica y climatización del data center» (3 procesos);
- «estudios, diseños y adecuación física, cableado estructurado, aire
  acondicionado y extracción mecánica» (≈$7.637 M);
- «mantenimiento de redes, equipos hidrosanitarios, tanques de agua potable y
  aires acondicionados»;
- «consultoría para el diseño de instalaciones eléctricas, datos y sistema
  HVAC».

Los 220 restantes son AC puro (mantenimiento, suministro e instalación de
equipos: Registraduría, ICBF, SENA, alcaldías). El resto de los 267 de la
lectura amplia son frío industrial (cuartos fríos, cadena de frío) y
ventilación mecánica; no son trabajo de NEG pero tampoco son el problema que se
pidió medir.

**(b) Fuera del AC: lo que un veto por código se lleva.** Las filas que caen
bajo `72101511` sin hablar de AC incluyen: *«obras de mantenimiento y
adecuación de instituciones educativas»* ($338 M) y *«mantenimiento de equipos
electromecánicos del Jardín Botánico»* ($100 M). Dentro de `721512` y del `40101701` secundario
aparece obra civil codificada como HVAC: *construcción y adecuación de las
estaciones de monitoreo de calidad de agua* ($1.189 M), *adecuaciones de
infraestructura física de ambientes de aprendizaje* ($1.349 M), *mantenimiento
de la sede territorial*, *suministro e instalación de infraestructura
tecnológica y eléctrica*, *adecuación de la sede de la territorial*. Esto
coincide con lo que `docs/limpieza-puerta-clases.md` §5.2 ya había advertido de
`721512` («clase mixta»), ahora con el desglose de qué hay dentro.

**Conclusión de §1.** El veto tendría que ser **más fino que «quitar 7215» y
también más fino que «quitar `721512`»**. La forma que mejor equilibra lo
medido es un **veto por código de 8 dígitos** empezando por `72101511`
(143 AC de 255, 3 casos colaterales); ampliar a `721512` suma otros 20 AC pero
12 casos de trabajo real más. Lo que queda (los mixtos y el AC escondido en
códigos genéricos como `72101500` —26 procesos— o `72154100`) no se puede
sacar por código sin llevarse trabajo bueno.

### 1.4 · Lista de candidatos a quitar

| código / clase | procesos persistibles | AC inequívoco | observación |
|---|---|---|---|
| `72101511` (clase 721015) | 161 | 143 (89 %) | **candidato principal** |
| `72151207` (clase 721512) | 35 | 20 | la otra mitad es frío industrial y mantenimiento de data center |
| `72151200` (clase 721512) | 24 | 12 | contiene obra civil real (ver §1.3b) — **cuidado** |
| `40101701` (entra por secundario) | 12 | 11 | un caso es adecuación de una sede |
| `72151203`, `72151204` (clase 721512) | 2 / 1 | 0 | no son AC; **no incluir** |

No se recomienda ninguna clase de 6 dígitos completa. **Hay que decidir**
(negocio, no medición): si los mixtos de §1.3a —mantenimiento eléctrico más AC—
son trabajo que NEG quiere.

---

## 2 · Vetos de ASCENSOR y EXTINTOR

### 2.1 · Cuántos entran, y por qué puerta

| | procesos | contratos | presupuesto | sobre piso |
|---|---|---|---|---|
| objeto con `ASCENSOR` / `ASCENSORES` | **163** | 142 | $17.393 M | 100 |
| objeto con `EXTINTOR` / `EXTINTORES` | **115** | 114 | $2.067 M | 25 |
| en ambos | 0 | | | |
| unión | 278 | 256 | $19.460 M | |

Puerta: ascensor **158 por familia**, 3 por secundario, 2 por clase sin texto;
extintor **113 por familia**, 2 por secundario. En código de 8 dígitos están
concentrados: ascensor en `72101506` (108 persistibles, 95 de ascensor) y
`72154010` (30, 24); extintor en `72101516` (72, 67) y `72101509` (76, solo 29,
porque ese código también cubre sistemas contra incendios).

### 2.2 · Revisión caso por caso: ¿hay trabajo real de NEG?

Leí los 278 objetos. **Extintores: ninguno es trabajo de NEG.** Son recarga,
mantenimiento y compra de extintores portátiles. Dos casos dudosos por tocar
sistemas fijos contra incendios (*gabinetes contra incendios*; *sistemas de
protección contraincendios*) — redes de agua contra incendios podrían caer en
hidráulica, pero ahí el extintor no es el objeto.

**Ascensores: la gran mayoría es mantenimiento y certificación de ascensores**
(ajeno a NEG). Pero hay **8 procesos (6 contratos, $3.340 M) donde el ascensor
es un ítem de paso dentro de trabajo que NEG sí hace**:

- *«Mantenimiento, adecuación y/o construcción de redes y equipos hidráulicos,
  eléctricos, regulados, equipos especiales y ascensores en los equipamientos
  del Municipio de Funza»* — 3 procesos de $780 M cada uno: es el caso exacto
  que la pregunta quería proteger;
- *«Diagnóstico y mantenimiento de sistemas de bombeo, motores, motobombas,
  hidroneumáticos, ascensores, red contra incendios…»* ($568 M);
- *«Obras complementarias… centro de arte y cultura»* con un ascensor como un
  grupo más ($278 M);
- *«Mantenimiento de plantas eléctricas de emergencia y del ascensor»* y
  *«planta eléctrica, ascensor, bombas de agua»* (3 procesos).

Y **4 dudosos** donde el objeto es una **obra** alrededor del ascensor
(*«obras para la adecuación del ascensor en torre de control»*, $1.000 M × 3;
*cerramiento en malla metálica del ascensor panorámico*). No decido; el
tamaño de dos de ellos probablemente excede la capacidad de NEG.

### 2.3 · La forma del veto y el número que dice si funciona

**Forma 1 — añadirlos como negativos (como `SOFTWARE`).**
Simulado con el clasificador real (`ASCENSOR`, `ASCENSORES`, `EXTINTOR`,
`EXTINTORES`, `RECARGA EXTINTORES`):

| | siguen dentro | por qué sobreviven |
|---|---|---|
| ascensor | **160 de 163 (98,2 %)** · 139 de 142 contratos | los 160 entran por **código** (158 familia + 2 clase); el clasificador no consulta negativos en esa vía |
| extintor | **114 de 115 (99,1 %)** · 113 de 114 contratos | 113 por **código**; **1** por la regla asimétrica (entra por secundario y trae un término fuerte) |
| unión | **274 de 278 (98,6 %)** | |

**Ese es el número que contesta la pregunta: el veto como negativos no
funciona.** Quita 4 de 278. Y la causa dominante **no** es la asimetría del
término fuerte (explica 1 caso de 274) sino que la vía de familia no mira los
negativos. Cambiar la regla del término fuerte no arreglaría nada; hay que
decidir otra cosa:

**Forma 2 — veto por código de 8 dígitos** (mismo mecanismo nuevo que §1):

| código | salen | del objetivo | sin la palabra | de NEG real |
|---|---|---|---|---|
| `72101506` + `72154010` (ascensor) | 138 procesos · 122 contratos · $10.200 M | 119 de 163 (73 %) | 19 | 4 ($1.070 M): obra «modernizar, adecuar y remodelar inmueble» ($300 M) y mantenimiento del aeropuerto de Cartagena |
| `72101516` (extintor) | 72 · 72 contratos · $1.491 M | 67 de 115 (58 %) | 5 | 3 ($601 M): redes contra incendios y bombeo con planta eléctrica |

Alcanza más de la mitad, pero deja 44 ascensores y 48 extintores que entran
bajo códigos genéricos (`72101500`: 1.308 persistibles, 29 de ellos de estas
dos cosas) que no se pueden vetar por código sin llevarse mil procesos buenos.

**Forma 3 — veto por objeto que se aplique también a la vía de familia.**
Es la única que llega a los 278, pero para no vetar los 8 ascensores-de-paso de
§2.2 tendría que **no** aplicar cuando el objeto trae trabajo propio de NEG.
Esa es exactamente la regla del término fuerte, ahora aplicada a todas las
vías: «un negativo bloquea solo si el objeto no trae un término fuerte». Medir
cuántos de los 8 ascensores-de-paso y de los 35 AC mixtos quedarían dentro por
esa regla exige el vocabulario con el que se decida «término fuerte» para cada
una; con el léxico v1.1 vigente la lectura es que los mixtos más claros traen
bigramas del oficio (`SISTEMAS ELECTRICOS`, `INFRAESTRUCTURA FISICA`,
`REDES HIDRAULICOS`) y quedarían dentro, y los AC o ascensores puros no. **No
lo medí como número**, porque requiere decidir esa regla antes; queda como
decisión.

---

## 3 · «Ya no alcanza»

### 3.1 · Método, y por qué el corte (a)/(b) es frágil

`porQueNoAlcanza` necesita un «hoy». Sin leer la colección viva no se conoce el
día real en que el radar ingirió cada proceso. **Supuesto declarado**: el radar
ingiere sobre `coalesce(publicación, recepción)` y el dataset abierto llega con
**2 días de retraso** (`docs/latencia-fuente.md`); por tanto un proceso entra a
los **δ = 2 días** de su fecha de publicación (día civil de Bogotá), y se
evalúa `porQueNoAlcanza(proceso, publicación + δ, 4 h/día)` con el cierre que
hoy trae el dataset.

Esto tiene dos sesgos que no se pueden corregir sin la colección:

- **El cierre es el vigente, no el de la fecha de ingesta.** Si una adenda
  amplió el plazo, el cierre vigente es *posterior* al de entonces, y el corte
  **sobrestima (b)** (trabajables) y subestima (a).
- **δ es un supuesto**, y la sensibilidad es enorme (tabla abajo): con δ=0 ya
  no hay vencidos y con δ=7 casi la mitad lo están.

Por eso **no considero fiable el reparto (a)/(b) como número único**; sí lo
son las cifras que no dependen de δ (fecha dudosa, y los rangos de la tabla).

### 3.2 · Resultado (δ central = 2 días)

| | persistibles (6.995) | sobre piso (5.929) |
|---|---|---|
| **(a)** cierre ya vencido al ingerirse | 224 (3,2 %) | 205 (3,5 %) · 201 contratos |
| **(a′)** cierre vigente pero **no da tiempo** de armarla (`ventana_insuficiente`) | 1.073 (15,3 %) | 898 (15,1 %) · 875 contratos |
| **(b)** entra trabajable | 5.622 (80,4 %) | 4.766 (80,4 %) · 3.300 contratos |
| **(c)** fecha dudosa | 76 (1,1 %) | 60 (1,0 %) |

Se pedían tres cortes; separé (a) en dos porque son hechos
distintos: **(a)** es «el plazo ya había pasado» (dato duro) y **(a′)** es «el
plazo no había pasado pero no daba el tiempo» (depende del modelo de horas por
modalidad). La suma (a)+(a′) es **1.297 persistibles / 1.103 sobre piso**
(menor cuantía 573 · mínima cuantía 471 · régimen especial 253; sobre piso 573 · 331 · 199).

**(c) fecha dudosa — 76, con su razón:** 68 (52 sobre piso) sin fecha de publicación (la
referencia es la recepción de ofertas, o sea el cierre: la fecha de ingesta no
se puede reconstruir), 7 sin fecha de cierre, 1 con cierre anterior a la
publicación. No se les asigna corte.

**Sensibilidad al supuesto (sobre piso):**

| δ (días) | (a) vencida | (a′) no da tiempo | (b) trabajable | (c) |
|---|---|---|---|---|
| 0 | 0 | 244 | 5.625 | 60 |
| 1 | 32 | 512 | 5.325 | 60 |
| **2** | **205** | **898** | **4.766** | 60 |
| 3 | 766 | 732 | 4.371 | 60 |
| 5 | 1.464 | 674 | 3.731 | 60 |
| 7 | 2.351 | 899 | 2.619 | 60 |

### 3.3 · Lo que esto dice, y lo que no

- **Lo robusto**: aun con el supuesto más favorable (δ=0), **~244 procesos al
  año no daban tiempo desde el primer día** (a′), y con δ = 1 a 3 días la suma (a)+(a′) sobre piso es 544, 1.103 y 1.498.
  Lo que no depende del supuesto es que (a′) nunca es cero.
- **La cuarta exclusión del 7-dic ya hace de (a):** `planearEscritura` no crea
  los que nacen con el cierre pasado (`nacieron_vencidas`). Lo que ese filtro
  **no** cubre es (a′): procesos con cierre futuro pero sin tiempo. Si el
  objetivo es que no lleguen a la cola, (a′) —no (a)— es el hueco.
- **(b), la cancha del comercial.** Entre el ingreso y el cierre, la mediana es
  de **6 días calendario** (p25 4, p75 12; sobre piso 7/4/13). La pregunta de
  «cuántos se vencerían estando en el panel» tiene respuesta casi trivial —
  todos, en menos de dos semanas—; lo medible es el margen que se pierde en
  el panel, no si se vence.
  *Nota de método*: calculé también cuántos (b) están vencidos «hoy»
  (2026-12-20): 5.620 de 5.622, pero es una cifra **degenerada** (la ventana
  cerró el 9 de diciembre); no la uso.
- **La cifra de referencia de ~332 no se reproduce**, y no la forcé. Ninguna de
  mis cuentas la da con un criterio razonable: (a) a δ=2 es 205/224 y a δ=3
  766/943; (a)+(a′) sobre piso a δ=1 es 544 y a δ=3 es 1.498. Probablemente cuenta otra cosa (los
  documentos ya creados, o una ventana de ingesta distinta) y eso solo se
  aclara con la colección.
- **Traslape con la limpieza de §1–2:** de los 1.103 que no alcanzan al
  entrar, solo 16 son además AC/ascensor/extintor. Los dos ruidos son casi
  independientes: limpiar uno no limpia el otro.

---

## 4 · Lo dudoso, con su razón

1. **El AC mixto (35) y los ascensores de paso (8)** salen de una lectura mía de
   los objetos; otra persona podría marcar distinto los límites (¿el
   mantenimiento eléctrico de un data center con AC es de NEG?). Las listas de
   ids están en el script para que se revisen.
2. **Los 4 ascensores-obra y los 2 extintores con sistemas fijos** no los
   decido.
3. **Los códigos `72101500` / `72154100`** esconden AC (26 y 12
   procesos en los dos primeros) que ningún veto por código toca sin daño grande.
4. **(3) es un modelo, no un registro** (§3.1). Los números de (a)/(a′)/(b)
   dependen de δ y de que el cierre no haya cambiado.
5. **Territorio.** `DEPARTAMENTOS_INGESTA` incluye hoy Boyacá y Antioquia además
   de Bogotá y Cundinamarca; las cifras son sobre esos cuatro.
6. **Lectura amplia vs. inequívoca del AC.** Las cifras de §1 son sobre la
   inequívoca (255); la amplia añade 12 procesos de frío y ventilación, que no
   cambian ninguna conclusión.

## 5 · Lo que NO se pudo medir

- **La fecha real de ingesta** de cada proceso ni el cierre que tenía ese día
  (solo está en la colección viva): de ahí el supuesto δ.
- **Cuántos de estos procesos ya existen como documentos**, cuáles se trabajaron
  o se descartaron en la bandeja, y por tanto el **costo real en la cola** del
  ruido: eso es una consulta a Firestore, que esta medición no hace.
- **El efecto de una regla de «término fuerte» extendida a todas las vías**
  (§2.3, forma 3): depende de una decisión previa de vocabulario.

## 6 · Método y controles

- **Palabras completas, nunca `includes`.** El objeto se normaliza con
  `normalizarObjeto` y se busca la secuencia de palabras; así `EXTINTOR` no
  casa con otra palabra por subcadena.
- **Códigos por dígitos** (`digitosCategoria`): `V1.72103300` y `V172103300`
  comparan igual. Los secundarios se leen con `categoriasSecundarias`.
- **Criterio real, sin reimplementar.** El universo es `ingerirSecop`; los
  vetos se simulan re-ejecutando el clasificador (sustituyendo el código
  principal por uno fuera de familia, o ampliando la lista de negativos).
  Control: el veto de ascensor/extintor por negativos no saca nada que no
  mencione ascensor, extintor o recarga (0 inesperados).
- **Cosecha verificada**: `paramsIngesta` con la ventana de publicación y conteo contra el servidor con `verificarCosecha` (45.271 filas completas).
- El script no se compila bajo `tsc` del proyecto (solo cubre `src`); se
  revisó con un `tsc --noEmit` aparte apuntado al archivo: los únicos errores
  son los de tipos de Node, que tampoco satisfacen los otros scripts del
  directorio.
