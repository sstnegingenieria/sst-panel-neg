# La llave de identidad de una licitación — medición de la llave compuesta

*Medido el 2 de diciembre de 2026 sobre `p6dx-8zbt`, para decidir si el radar y
el raspador pueden reconocer «el mismo proceso» sin un reconciliador.*

Reglas duras aplicadas, las de siempre:

- **ningún filtro `>=` sobre fechas** — un `>=` excluye los nulos y fabrica una
  pérdida que no existe;
- **nulos contados aparte**, antes de cualquier tasa;
- **el denominador escrito al lado de cada porcentaje**;
- si un dato no permite responder algo, se dice en vez de estimarlo.

**Universo**: territorio NEG (Bogotá + Cundinamarca) × las cuatro modalidades de
`MODALIDADES_INGESTA`. **203.662 filas · 150.329 portafolios.** El mismo
universo de la medición anterior, para que las cifras sean comparables.

---

## 0 · El hallazgo que disuelve el problema: los dos canales ya comparten un identificador

**Esto va primero porque vale más que toda la medición de la llave: no resuelve
el problema de identidad, lo disuelve.**

El conjunto abierto **publica él mismo la dirección del detalle**. La URL que
trae cada fila en `urlproceso.url` y la URL que abriría el raspador son la misma,
con el mismo `noticeUID`:

```
https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.11217338
```

Medido sobre el universo (203.662 filas):

| | valor | denominador |
|---|---:|---|
| `urlproceso.url` nula | **0** | 203.662 |
| con `noticeUID=CO1.NTC.` | 200.152 = **98,28 %** | 203.662 |
| **colisión**: URL que cubre >1 portafolio | **2** = 0,001 % | 200.146 llaves |
| filas en esas 2 URLs colisionadas | 3.518 = 1,73 % | 203.662 |
| **partición**: portafolio con >1 URL | 27.321 = **18,17 %** | 150.329 |

Lectura, y es doble:

- **La URL es un identificador exacto de FASE, no de licitación.** Su partición
  (18,17 %) es la misma que la de la fecha de publicación, y por la misma razón:
  cada fase publica su propio aviso. Como llave de licitación no sirve. El
  control con `id_del_proceso` lo confirma: 0 colisiones, 18,22 % de partición —
  el mismo nivel de granularidad.
- **Pero como llave de «la página que el raspador abrió» es exacta y nativa.**
  Las 2 colisiones son URLs genéricas compartidas por 3.518 filas —el 1,72 % que
  no trae `CO1.NTC.`—, no avisos reales.

### La consecuencia: el modo enriquecimiento no tiene problema de identidad

> **Si el raspador solo abre detalles a los que llega SIGUIENDO
> `urlproceso.url` de una fila que el radar ya ingirió, no hay nada que
> emparejar.** Lo capturado se escribe colgando de un documento cuyo
> `id_del_portafolio` ya se conoce. **Cero conjetura, cero reconciliador, cero
> llave compuesta.**

No es que la identidad se resuelva bien: es que **no hay identidad que
resolver**. El raspador no acuña nada, no busca nada y no descubre nada — recibe
la dirección de la fuente que ya tiene la identidad, y devuelve campos a ese
mismo documento. La duplicación no se evita con una regla: es
**estructuralmente imposible**, que era la condición de partida.

El diseño de ese modo está en `docs/diseno-raspador-enriquecimiento.md`.

### Entonces, para qué sirve el resto de este documento

La llave compuesta **solo hace falta para el caso de descubrimiento**: un
proceso que el raspador ve en la lista del portal y que el conjunto abierto
**no tiene**. Ese caso dejó de ser teórico el 2 de diciembre
(`docs/tamano-dataset-serie-diaria.md`), y es justo el caso en el que la
identidad es conjetura — porque no hay fila con la que cruzar.

| caso | identidad | hace falta |
|---|---|---|
| **enriquecimiento** (el raspador sigue la URL del conjunto) | `noticeUID` nativo, exacto | **nada** |
| **descubrimiento** (el portal lo tiene, el conjunto no) | llave compuesta, conjetura al 0,022–0,092 % | emparejamiento reversible (§7) |

**El modo descubrimiento no se diseña hasta que el umbral de
`docs/tamano-dataset-serie-diaria.md` §4-bis se cumpla** — umbral fijado por
adelantado, no a criterio posterior. Lo que sigue es la medición que lo
sostiene cuando llegue ese día.

---

## 1 · La normalización, declarada exactamente

No «se normaliza la referencia». Esto, en este orden:

1. **Quitar el sufijo de fase**, literal, en la forma ` (<etiqueta>)` —
   espacio, paréntesis, etiqueta, paréntesis. Las siete etiquetas observadas:
   `Presentación de oferta` · `Presentación de observaciones` ·
   `Presentación de Observaciones` · `Manifestación de interés (Menor Cuantía)` ·
   `Fase de ofertas` · `Clarification submission` ·
   `Pré-Calificación de competidores`.
2. **`trim()`** — espacios al inicio y al final.
3. **`upper()`** — a mayúsculas.

Tres cosas que esta declaración tiene que decir porque limitan el resultado:

- **El paso 1 distingue mayúsculas de minúsculas.** Por eso la lista trae dos
  veces «Presentación de observaciones» con la O cambiada: son dos etiquetas
  distintas en el dato. Una etiqueta de fase que no esté en la lista **no se
  quita**, y entonces parte el proceso. La lista es empírica, no normativa.
- **`upper()` no quita tildes.** `RESTAURACIÓN` y `RESTAURACION` siguen siendo
  dos llaves. No se midió plegado de tildes.
- **La variante «sin espacios»** —quitar *todos* los espacios internos— se
  midió aparte, porque el pedido la incluía. **Resultó peor** (§5.d) y no es la
  que se recomienda.

---

## 2 · Las dos tasas, y por qué hacen falta las dos

Apuntan en direcciones opuestas y una llave puede ser buena en una y desastrosa
en la otra. El árbitro de las dos es `id_del_portafolio`, el identificador
nativo de licitación del propio dataset.

| | qué cuenta | qué duele |
|---|---|---|
| **COLISIÓN** | una llave que cubre **>1 portafolio** | funde dos procesos distintos en un expediente. Expediente corrupto |
| **PARTICIÓN** | un portafolio que produce **>1 llave** | separa en dos lo que es un solo proceso. Trabajo duplicado, aviso repetido |

El comparador: el portafolio como verdad tiene **4 anomalías en 150.329
(0,003 %)** — cuatro portafolios cuyas filas cruzan más de una entidad. Es el
piso contra el que se mide cualquier conjetura.

---

## 3 · Censo de nulos, antes de cualquier tasa

Sobre las 203.662 filas del universo:

| campo | nulos o vacíos | % del universo |
|---|---:|---:|
| `referencia_del_proceso` | 0 | 0,00 % |
| referencia normalizada (§1) | 0 | 0,00 % |
| `nit_entidad` | 0 | 0,00 % |
| `entidad` (nombre) | 0 | 0,00 % |
| `precio_base` | 0 | 0,00 % |
| `id_del_portafolio` | 0 | 0,00 % |
| **`fecha_de_publicacion_del`** | **2.971** | **1,46 %** |

**El único campo con nulos es la fecha de publicación.** Eso ya es un
argumento contra incluirla: 1,46 % de las filas no tendrían llave calculable en
absoluto — ni mala, inexistente.

Por eso las tasas van en dos bloques: **A** sobre el subconjunto donde los
cuatro campos están presentes (comparación limpia de las cuatro llaves), y **B**
sobre el universo entero (para las tres llaves que no tienen nulos).

---

## 4 · Las tasas acumulativas

Todas con la normalización **declarada en el §1** — sufijo de fase quitado,
`trim`, `upper`, **espacios conservados**. Las cuatro tablas las reproduce
`scripts/sigp/medir-llave-identidad.mjs` (sin credenciales de ningún tipo).

### Bloque A · subconjunto con fecha presente — 147.977 portafolios

Acá van las cuatro llaves, porque es el único subconjunto donde la cuarta se
puede calcular.

| llave | colisión (llaves) | colisión (filas) | partición (portaf.) | partición (filas) |
|---|---:|---:|---:|---:|
| **1** referencia normalizada | 4.027/134.035 = **3,004 %** | 13,08 % | 925/147.977 = 0,625 % | 1,21 % |
| **1+2** + NIT de la entidad | 117/148.858 = **0,079 %** | 0,13 % | 925/147.977 = 0,625 % | 1,21 % |
| **1+2+3** + `precio_base` | 10/150.025 = **0,007 %** | 0,01 % | 1.959/147.977 = 1,324 % | 2,73 % |
| **1+2+3+4** + fecha y hora | 0/200.550 = **0,000 %** | 0,00 % | 26.882/147.977 = **18,166 %** | **39,64 %** |

### Bloque B · universo entero — 150.329 portafolios

Las tres llaves que no tienen nulos, sobre las 203.662 filas completas.

| llave | colisión (llaves) | colisión (filas) | partición (portaf.) | partición (filas) |
|---|---:|---:|---:|---:|
| **1** referencia normalizada | 4.128/136.740 = **3,019 %** | 13,07 % | 1.454/150.329 = 0,967 % | 1,82 % |
| **1+2** + NIT de la entidad | 140/151.779 = **0,092 %** | 0,16 % | 1.454/150.329 = 0,967 % | 1,82 % |
| **1+2+3** + `precio_base` | 24/152.956 = **0,016 %** | 0,03 % | 2.486/150.329 = 1,654 % | 3,31 % |

### Bloque C · la normalización y el campo de entidad, cara a cara

Cuatro llaves sobre el universo entero, mismo pipeline, para aislar dos
decisiones: quitar espacios o no, y NIT o nombre.

| llave | colisión (llaves) | colisión (filas) | partición (portaf.) | partición (filas) |
|---|---:|---:|---:|---:|
| ref **sin espacios** + **NIT** | 340/151.575 = 0,224 % | 846 = 0,42 % | 1.453 = 0,967 % | 3.708 = 1,82 % |
| ref **con espacios** + **NIT** | 140/151.779 = 0,092 % | 323 = 0,16 % | 1.454 = 0,967 % | 3.710 = 1,82 % |
| ref **sin espacios** + **NOMBRE** | 228/151.691 = 0,150 % | 590 = 0,29 % | 1.457 = 0,969 % | 3.720 = 1,83 % |
| ref **con espacios** + **NOMBRE** | **33/151.890 = 0,022 %** | **77 = 0,04 %** | 1.458 = 0,970 % | 3.722 = 1,83 % |

---

## 5 · Cuánto compra cada campo

**(a) El campo de entidad compra casi todo, y es gratis.** De 3,019 % a 0,092 %
de las llaves (**33×**), de 13,07 % a 0,16 % de las filas, con **partición
idéntica**: 1.454 portafolios partidos antes y 1.454 después. Que no cueste nada
tiene una razón estructural: la partición la causa que la entidad **edite la
referencia** entre fases, no el campo de entidad en sí. Añadir entidad no puede
partir nada, porque la entidad de las filas de un mismo portafolio es casi
siempre la misma. **Este es el campo que hay que poner, y es el único
imprescindible.**

**(b) El presupuesto compra de verdad, pero cuesta más de lo que compra.**
Hay que decirlo con los números y no redondear a favor de la conclusión: las
colisiones caen **5,8×** (140 → 24 llaves; 324 → 59 filas). No es despreciable.
Lo que pasa es que la partición sube **71 %**: 1.454 → 2.486 portafolios,
3.710 → 6.748 filas. El motivo es obvio dicho así: **el presupuesto oficial
cambia entre fases.**

El cambio es **265 filas menos de fusión a cambio de 3.038 filas más de
partición** — 1 a 11,5. Fundir dos procesos es peor que separar uno (expediente
corrupto contra aviso repetido), pero no once veces peor; y con el mecanismo de
reversibilidad del §7 la fusión deja de ser corrupción y pasa a ser ajuste, lo
que acerca los dos costos y deja la proporción hablando sola. **Queda fuera de
la llave** — pero no se tira: su lugar es el de campo de corroboración (§6).

**(c) La fecha y hora de publicación es ruinosa como componente de llave.** Las
colisiones van a **cero exacto** —el número que se ve bien en un informe— y la
partición explota a **18,166 % de los portafolios y 39,64 % de las filas**. Es
decir: **cuatro de cada diez filas quedarían separadas de su propio proceso.**
La razón es que cada fase tiene su propio instante de publicación: la fecha no
es un atributo del proceso, es un atributo de la fase. Y encima 1,46 % de las
filas no la tienen (§3). Queda descartada por dos caminos independientes — y
por un tercero, peor, en §6.

**(d) Quitar los espacios es un mal cambio, y el pedido lo incluía.** Con NIT,
quitar espacios **duplica** las colisiones (0,092 % → 0,224 % de las llaves,
2,4×) y compra **un** portafolio de partición menos, de 150.329. La causa es
aritmética: borrar separadores convierte referencias distintas en la misma
cadena. Por eso la normalización declarada del §1 **conserva los espacios**, en
contra de lo pedido, y queda escrito que fue una decisión medida y no un olvido.

**(e) La premisa sobre la llave «débil» no se sostiene, y conviene decirlo
claro.** El pedido partía de que el 0,22 % medido antes estaba inflado porque se
usó el **nombre** de la entidad, inestable, de modo que parte de esas
«colisiones» serían particiones disfrazadas. **No puede ser así:** un nombre
inestable puede **partir** una licitación en dos llaves, nunca **fundir** dos
licitaciones en una. La inestabilidad del nombre solo puede subir la partición
—y la medición dice que la sube en 4 portafolios de 150.329, 0,003 puntos.

Medido cara a cara, el **nombre gana**: 0,022 % de llaves en colisión contra
0,092 % del NIT, es decir **4× mejor**, a cambio de 4 portafolios partidos más.
Y la razón también es estructural, en espejo de (a): el nombre es **más fino**
que el NIT. Una entidad con un NIT tiene varias dependencias con nombres
distintos, y son esas dependencias las que numeran sus propias referencias.

El 0,22 % anterior, entonces, no era un artefacto del campo elegido. La
comparable más cercana a esa medición —referencia **sin espacios** + nombre— da
0,150 % de llaves y 0,29 % de filas; conservando los espacios baja a 0,022 % y
0,04 %. **La mejora estaba en la normalización, no en el campo de entidad**, que
es justo al revés de donde se la buscaba. (Las dos cifras no son byte a byte
comparables: la anterior se midió con otro detalle de normalización. Lo que sí
queda establecido es la dirección.)

**Mejor llave medida**: referencia (sufijo de fase quitado, `trim`, `upper`,
**espacios conservados**) **+ nombre de la entidad** →
**0,022 % de las llaves · 0,04 % de las filas** en colisión;
0,970 % de los portafolios · 1,83 % de las filas en partición.

Contra el piso del portafolio (0,003 %), eso es ~7× más sucio en el mejor caso
y ~30× en la variante con NIT — no los ~56× de la versión débil. **No llega al
nivel del portafolio.** La llave compuesta mejora mucho y sigue siendo
conjetura.

---

## 6 · La pregunta que decide: qué publica el portal

*«De nada sirve una llave excelente si el raspador no puede calcularla desde lo
que ve.»* Confirmado contra el registro de las capturas de Giovanny —
observación directa del portal, no medición nuestra, y no raspado.

Las capturas establecen dos cosas distintas:

- **La lista de resultados trae**: entidad, referencia, descripción, fase actual
  y fecha de publicación. **No trae el cronograma** — solo el detalle lo tiene.
- **El detalle trae**, para el proceso de la captura (`DSAJBO-SAMC-008-2026`,
  Rama Judicial — Dirección Seccional de Administración Judicial de Bogotá):
  referencia, entidad, modalidad, objeto, **$564.337.823**, UNSPSC 72101500 /
  72153204 / 81101500, **publicada el 11/11/2026 9:00 PM**, y el cronograma
  completo de 21 fechas con hora.

Y acá la pregunta se vuelve más dura que «¿se ve?». La que importa es
**«¿coincide?»** — un campo visible cuyo valor difiere entre canales no empareja
nunca: garantiza el duplicado que se quiere evitar. Contrastada la captura
contra la fila del dataset para esa misma referencia:

| campo | portal (captura) | dataset `p6dx-8zbt` | ¿sirve para la llave? |
|---|---|---|---|
| referencia | `DSAJBO-SAMC-008-2026` | `DSAJBO-SAMC-008-2026` | **sí** — idéntica |
| entidad (nombre) | «Rama Judicial … Dirección Seccional de Administración Judicial de Bogotá» | `Rama Judicial- Dirección Seccional de Administración Judicial de Bogotá` | **sin confirmar** — ver abajo |
| entidad (NIT) | **no consta en el registro de las capturas** | `800165862` | **sin confirmar** |
| presupuesto | `$564.337.823` | `precio_base = 564337823` | **sí, exacto** (n = 1) |
| fecha y hora | `11/11/2026 9:00 PM` | `2026-11-11T20:21:01.354` | **NO — difieren 39 min** |

Tres consecuencias, en orden de importancia:

1. **La fecha y hora queda descartada definitivamente.** No es un problema de
   formato ni de zona: 20:21:01 y 21:00:00 son **instantes distintos**. Lo que
   el portal llama «fecha de publicación» y lo que el dataset guarda en
   `fecha_de_publicacion_del` no son el mismo evento. Una llave que la incluya
   **no empareja ni una vez** entre los dos canales. Sumado al 18 % de partición
   y al 1,46 % de nulos: tres motivos independientes.
2. **El presupuesto sí viaja igual** — el número coincide al peso. Pero §5.b ya
   lo descartó como componente de llave por la partición que cuesta. Su lugar
   correcto es otro: **campo de corroboración** para decidir un empate, no parte
   de la llave.
3. **El componente de entidad es el punto abierto, y es el único.** El dataset
   escribe `Rama Judicial- Dirección Seccional…` (guion pegado, sin espacio
   antes): un formato idiosincrásico. Que el portal lo muestre **byte a byte
   igual** no está establecido por las capturas, y no se va a suponer en ninguna
   dirección. Y el **NIT no consta** en lo capturado.

### Lo que falta, y es una sola mirada humana

> **Para Giovanny, en la pantalla de detalle de un proceso cualquiera:**
> **(1)** ¿aparece el **NIT** de la entidad en alguna parte del detalle?
> **(2)** El nombre de la entidad, ¿se muestra **exactamente** como
> `Rama Judicial- Dirección Seccional de Administración Judicial de Bogotá`
> —con el guion pegado al «Judicial» y sin espacio antes— o con otra
> puntuación?
>
> No se verifica raspando; lo confirma una mirada. Y hasta que esté confirmado,
> **el componente de entidad de la llave es conjetura sobre conjetura.**

Si el nombre difiere en puntuación entre canales, la llave por nombre **no
sirve para el cruce** aunque sea la mejor **dentro** del dataset, y habría que
volver al NIT (0,092 %) si está visible, o a resolver la entidad por búsqueda en
vez de por igualdad de cadena.

---

## 7 · El requisito que va en cualquiera de las dos salidas: reversibilidad

**Si el emparejamiento resulta equivocado, hay que poder separar los registros
sin perder el trabajo hecho encima.** Eso convierte un error de identidad de
«expediente corrupto» en «ajuste», y es lo que hace tolerable una llave que es
conjetura y no identificador propio de la fuente.

Lo que exige del diseño, concretamente:

1. **El emparejamiento es un dato, no una fusión.** Nunca se escriben los campos
   de una fuente sobre los de la otra. Cada fuente vive en su propio
   sub-documento con su procedencia —`radar: ProcedenciaRadar` y
   `fuentes/portal` ya tienen esa forma— y el vínculo entre los dos es un campo
   explícito, con la llave que lo justificó, cuándo se calculó y con qué versión
   de la normalización. Separar = borrar el vínculo, no deshacer escrituras.
2. **Lo que una persona escribió encima cuelga del expediente, no del vínculo.**
   El criterio ya está en el repositorio y se aplica igual: *completa si falta,
   jamás reescribe*. Si el vínculo se rompe, el trabajo humano sigue donde
   estaba, y lo que se va es la fuente ajena.
3. **La separación deja traza, como la unión.** Quién separó, cuándo y por qué —
   el mismo patrón de `historial[]` de preliquidación y liquidación.
4. **Nada irreversible se dispara por el vínculo.** Si un aviso ya salió por los
   dos canales, el error se ve como aviso repetido —molesto— y no como un
   expediente que hay que reconstruir.

---

## 8 · Veredicto

- **La llave compuesta fuerte es de DOS campos, no de cuatro**: referencia
  normalizada (espacios conservados) + entidad. Los otros dos no compran nada:
  el presupuesto cuesta 71 % más partición, y la fecha **no coincide entre
  canales**.
- **No baja al nivel del portafolio.** 0,022 %–0,092 % de llaves contra 0,003 %:
  entre 7× y 30× más sucia. Mejora mucho sobre la versión débil, pero sigue
  siendo conjetura y por lo tanto **el requisito de reversibilidad (§7) no se
  levanta**.
- **Para el enriquecimiento no hace falta llave** (§0): el `noticeUID` es nativo
  y lo cargan los dos canales. Ahí la duplicación se vuelve imposible por
  construcción, que era la meta. Es el modo que se diseña y se construye.
- **El modo descubrimiento queda detrás del umbral** de
  `docs/tamano-dataset-serie-diaria.md` §4-bis, fijado por adelantado. Hasta
  entonces, esta medición es munición guardada, no una decisión pendiente.
- **Queda una sola pregunta abierta, y es una mirada humana**: si el detalle del
  portal publica el NIT, y cómo escribe el nombre de la entidad (§6).
