# Recall del radar — qué se queda afuera

*Medido el 13-nov-2026. Léxico v1.1 (43 términos, negativos SOFTWARE y DOTACION).*

Todo lo que se había medido hasta hoy era **precisión**: de lo que entra, cuánto
sirve. Eso se puede medir mirando la cola. El **recall** —qué se queda afuera—
no deja rastro en ninguna pantalla, así que hay que ir a buscarlo contra una
verdad externa.

La pregunta de Giovanny que abrió esto: *¿y lo que NEG nunca ha hecho?* El
léxico se derivó del histórico de NEG. Por bien calibrado que esté, ahí es
**ciego por construcción** — no es un defecto del criterio, es su límite.

---

## 1. Las cuatro puertas

El radar no es un criterio, son cuatro en fila. Importa saber en cuál se cae
cada pérdida, porque arreglar la equivocada no cambia nada:

| # | puerta | dónde se aplica |
|---|---|---|
| 1 | **modalidad** — solo mínima y menor cuantía | en la consulta a SECOP |
| 2 | **territorio** — Bogotá + Cundinamarca | en la consulta (Antioquia y Boyacá se traen solo para contar) |
| 3 | **código** — si existe y está FUERA de las 3 familias, se rechaza **aunque el texto coincida** | en casa |
| 4 | **léxico** — solo habla cuando no hay código | en casa |

> **Trampa que me comí en la primera corrida.** Conté `UNSPECIFIED` como
> «código fuera de familia» y me dio 69,6 % donde el real era 82,6 %.
> `UNSPECIFIED` es **tri-estado**: no es «fuera», es «SECOP todavía no le puso
> código» — el estado normal de lo recién publicado, y justo donde el texto
> tiene que hablar. Está documentado como la trampa 5 de `secopMapeo.ts` y aun
> así la repetí al medir.

---

## 1-bis. La puerta que la inferencia NO puede cerrar

> **Regla de negocio de Giovanny, 7-dic-2026.** La creación del proceso
> nunca se suprime por inferencia de manifestación; solo el cierre de ofertas
> vencido al nacer suprime el T0. Ante duda, se crea, se marca
> `MANIFESTACION_SIN_CONFIRMAR` y se audita.

Las cuatro puertas de arriba son las únicas que deciden si un proceso NACE, y
ninguna de ellas mira la manifestación de interés. Esta sección existe para
que eso no se reabra por buena intención: la tentación es real —si la fase
dice «presentación de oferta» y hubo manifestación antes, *parece* que la
puerta ya cerró y que crear el documento es ruido— y ceder a ella es
exactamente el descarte silencioso que el panel no debe hacer.

El principio es de Giovanny: **un proceso donde la manifestación todavía
podría ser viable no debe salir de la bandeja en silencio.** Tiene que quedar
visible para que alguien lo audite. Eso manda sobre la inferencia de fase.

### La asimetría, en una línea cada una

| qué se sabe | de dónde sale | qué le pasa al proceso |
|---|---|---|
| **Dato duro**: el cierre de ofertas ya estaba vencido cuando el radar lo encontró | `cronograma.cierre` contra `creado_en`, las dos fechas en el documento | No nace, y si ya existe no se le reclama: no hay T0. Es la lógica «nació vencida» |
| **Inferencia**: la fase sugiere que la manifestación cerró, pero no hay fecha que lo pruebe (`cronograma.manifestacion: null`) | `radar.fase` + `radar.fases_previas` | **Nace igual.** Queda visible en la bandeja, en el grupo que le corresponda, para auditoría |

La diferencia no es de grado: una es una fecha comparada con otra fecha, y la
otra es un razonamiento sobre el flujo de la menor cuantía. El límite de
manifestación **no está en datos abiertos** (medido: ausente en el 85,8 % de
10.421 procesos), así que la inferencia nunca va a poder probar lo que afirma.

### Dónde está esto en el código

- **La puerta del nacimiento no puede ver la manifestación.**
  `clasificarProceso` en `src/utils/sigp/secopMapeo.ts` recibe
  `(categoria, objeto, terminos, contexto, negativos)`: ni fase, ni
  cronograma. No es que no la consulte — es que no la tiene.
- **El plan de escritura tampoco.** `planearEscritura` en
  `src/utils/sigp/radarCorrida.ts` tiene dos ramas que no crean: el filtro de
  familia (los de `soloRefresco`, que refrescan si ya existen y nada más) y el
  piso de $20M. Ninguna lee `cronograma.manifestacion`, `radar.fase` ni
  `radar.fases_previas`.
- **Y la prueba más fuerte es de construcción:** `secopMapeo` escribe
  `cronograma.manifestacion: null` en **todos** los procesos que nacen del
  radar, porque esa fecha no existe en la fuente. Si `null` suprimiera la
  creación, el radar no crearía ni uno.
- **La inferencia existe, y corre después.** `manifestacionCerrada` —fase de
  presentación de oferta **y** manifestación entre las fases previas— solo se
  usa en `clasificarManifestacion` (para elegir en qué grupo se muestra) y en
  `porQueNoAlcanza` (para la frase de la fila). Las dos corren en el panel,
  leyendo documentos que ya existen.
- **Nada sale de la vista.** `repartirRadar` es una partición exhaustiva en
  **cuatro** grupos —sin fecha, vigentes, no alcanza, revisión de gerencia— y
  los cuatro se pintan. Un proceso no puede caer en ninguno. *(Eran cinco: el
  quinto, «llegaron tarde», lo eliminó la instrucción 15; ver abajo.)*

### ⚠ REVISADO el 8-dic-2026 por la instrucción 15 — el amarillo ya cubre al inferido

Lo que decía esta subsección quedó **obsoleto**, y se deja dicho en vez de
reescribirlo en silencio, porque el cambio es de criterio y no de redacción.

**Decía:** que `MANIFESTACION_SIN_CONFIRMAR` se levanta solo cuando la puerta
está abierta ahora (`fase === FASE_MANIFESTACION`), y que el proceso que ya
pasó a presentación de oferta no lo levanta porque tiene su propio grupo,
«llegaron tarde» — «pedir la fecha de un proceso que nadie pudo alcanzar es
trabajo inútil con forma de obligación».

**Giovanny decidió lo contrario el 7-dic-2026:**

> Solo llegan al panel los vigentes y los de fecha no confirmada; el muerto
> confirmado por cierre vencido no llega. **El inferido no es muerto: se marca
> y se audita.**

El argumento del «trabajo inútil» suponía como cierto justamente lo que no se
puede probar. Si la puerta solo se infiere cerrada, **pudo no estarlo**, y
entonces no era trabajo inútil: era una oportunidad apartada con una frase que
afirmaba más de lo que el dato sostiene. El rótulo de la sección decía «No
había nada que hacer», y eso es falso bajo inferencia.

**Lo que cambió en el código (instrucción 15):**

- El grupo «llegaron tarde» **ya no existe**. `clasificarManifestacion` perdió
  el paso que devolvía `llego_tarde`, y la variante salió del tipo.
- El motivo `manifestacion_cerrada` **salió de `porQueNoAlcanza`**. Era la
  segunda mitad del problema: aunque la fila ya no se apartara a un grupo,
  este motivo la mandaba a «ya no alcanza», que dice «no hay nada que hacer en
  ellos». Lo que aparta una fila vuelve a ser solo el **tiempo**.
- El caso inferido cae ahora en `sin_confirmar` — **marcado, visible y
  trabajable, en la bandeja normal**.
- El subtítulo «No había nada que hacer» se borró. La sección que queda en
  pantalla es el contador del #316, que **sí** se apoya en un dato duro.

**Lo que NO cambió, y es la mitad que sostiene la asimetría:** la exclusión
«nació vencida» del #316 sigue intacta. El muerto confirmado por cierre de
ofertas vencido al nacer **no se crea**. Dato duro suprime; inferencia marca.

Las dos salidas siguen abiertas en todos los casos: la compuerta de la fecha
bloquea los tres estados de compromiso, nunca `en_evaluacion` ni `descartada`.

**El inferido cuyo cierre ya pasó mientras estaba en la cola — RESUELTO el
8-dic-2026 por Giovanny.** Al caer el paso que lo desviaba, ese proceso baja la
escalera y termina en `revision_gerencia`. Se planteó como pregunta porque
nadie lo había decidido, y la respuesta fue: **se queda en revisión de
gerencia, pero el texto cambia.**

La cola decía «se pudo y no se hizo». Con el caso inferido adentro eso afirma
más de lo que se sabe: si la puerta solo se *infiere* cerrada, puede que no se
hubiera podido. El texto de pantalla pasa a llevar el hedge adelante:

> **«Posiblemente se podía y no se hizo:** la manifestación venció sin registro
> ni descarte. Gerencia revisa y deja la justificación.»

Sigue sin nombrar a nadie —la regla de siempre: el texto habla del proceso, no
de la persona— y ahora tampoco afirma una capacidad que no se puede probar. Hay
una prueba que fija el *Posiblemente* y que rechaza un «se pudo» sin hedge, para
que no se vuelva a endurecer sin leer esto.

### El límite de esta verificación, dicho

CATAM —el caso que motivó todo esto— **no puede ejercitar el marcado**. Su
documento lo escribió una corrida del 13-nov-2026, anterior a la captura de
fase y portafolio, así que no tiene `radar.fase`: `clasificarManifestacion` le
devuelve `no_aplica` y se queda en la bandeja normal, trabajable. Visible, que
es lo que la regla exige; sin marca, porque el dato con el que marcarlo no
está en el documento. Lo mismo vale para los 32 documentos de la sección 6-bis.

---

## 2. Las tres fuentes de verdad

### (a1) Los 23 procesos que NEG ganó en SECOP II

NIT 900975870, dataset `p6dx-8zbt`: 24 filas que colapsan a 23 procesos.

**19 de 23 — 82,6 %.** Coincide exacto con el `recall_ganados` que ya estaba
en el registro del léxico, lo cual es buena señal de que la medición no está
sesgada por cómo la escribí.

Los 4 que falla:

| puerta | caso |
|---|---|
| territorio (observado) | Boyacá — subestación eléctrica |
| territorio (observado) | Antioquia — mantenimiento a todo costo |
| modalidad | «Contratación régimen especial» — ferretería para adecuaciones |
| **código** | `V1.30171706` — adecuación de ambientes formativos. **El texto SÍ coincidía.** |

Dos de las cuatro son la **decisión territorial deliberada** de B.1c, ya medida
y ya revisable con número. Una es estructuralmente invisible (el régimen
especial no está en la consulta). **Una sola es culpa del filtro de familias.**

### (a2) Los 372 del registro histórico de Karen

**299 de 372 — 80,4 %.**

| puerta | n |
|---|---|
| léxico | **49** |
| modalidad «otra» | 22 |
| léxico, bloqueado por DOTACION | **1** |
| modalidad licitación pública | 1 |
| **código fuera de familia** | **0** |

**Cero** pérdidas por el filtro de familias. Todas las pérdidas corregibles son
del léxico.

> ⚠ **Un falso negativo que introduje yo hoy mismo — YA CORREGIDO.** El
> bloqueado por `DOTACION` era *«OBRAS DE ADECUACIÓN, MANTENIMIENTO Y DOTACION
> DE MOBILIARIO DE LA INFRAESTRUCTURA FÍSICA…»* — trabajo de NEG, con cuatro
> términos buenos adentro, vetado por una palabra. `DOTACION` midió 3 de 3
> ruido sobre la cola de 128, y esa medición de **precisión** no podía ver
> este caso.
>
> **`DOTACION` salió de los bloqueos por completo** el mismo día. Los 372
> quedan con CERO bloqueados. Costo de sacarlo: 3 procesos de ruido vuelven a
> la cola de hoy (111 en vez de 108) — ruido visible a cambio de un veto
> invisible. El criterio que salió de esto está en la bitácora: **un término
> negativo exige más evidencia que uno positivo, porque su error no aparece en
> ninguna métrica.**

### (b) SOLTEC — la verdad que no viene de nuestro pasado

Primero hubo que acertar con la empresa. Hay 13 adjudicatarios con «SOLTEC» en
el nombre. El de más volumen, **SOLTEC VM SAS** (204 procesos), **no es
comparable**: vende papelería, ferretería, elementos de aseo, y opera nacional
(Antioquia 37, Santander 17, Cauca 11…). El radar le trae 0 de 204, y hace
bien.

La comparable es **SOLTEC PROYECTOS DE INGENIERÍA S.A.S.** — 59 procesos, **52
en Bogotá + 4 en Cundinamarca** (56 de 59 en el territorio), **58 de 59 en las
dos modalidades**, y objetos que son literalmente el trabajo de NEG:
mantenimiento preventivo y correctivo de sedes, terrazas, baños, cubiertas,
adecuaciones.

**34 de 59 — 57,6 %.**

| puerta | n | |
|---|---|---|
| **léxico** | **11** | los vio y los dejó ir |
| **código fuera de familia** | **10** | 3 con texto coincidente |
| territorio | 3 | |
| modalidad | 1 | |

De los 10 del código, siete son trabajo distinto (conos de seguridad, carpas,
consultoría de redes, estanterías). De los 11 del léxico, unos 7 son trabajo de
NEG de verdad; los otros son torres de comunicaciones, puertas metálicas y un
objeto que dice literalmente «No definido».

---

## 3. La respuesta a la pregunta de diseño

> *«Si el recall contra SOLTEC es malo, el problema no es el léxico sino el
> filtro de familias.»*

**El recall contra SOLTEC es malo —57,6 %— y el problema SÍ es el léxico.**

Sumando las tres fuentes:

| puerta | pérdidas |
|---|---|
| **léxico** | **60** (0 + 50 + 11) |
| código fuera de familia | 11 (1 + 0 + 10) — y solo **4** tenían texto coincidente |
| territorio | 5 — decisión deliberada, ya medida |
| modalidad | 25 — fuera de la consulta por diseño |

El filtro de familias cuesta 4 pérdidas reales en toda la evidencia disponible.
El léxico cuesta 60.

---

## 4. Qué le falta al léxico, medido

Sobre los 11 que SOLTEC ganó y el radar vio y dejó ir. Dos hipótesis:

**MORFOLOGÍA** — el léxico aprendió el plural y no el singular. Tiene
`MANTENIMIENTOS PREVENTIVOS` y `PREVENTIVOS CORRECTIVOS`; **no tiene
`MANTENIMIENTO PREVENTIVO` ni `PREVENTIVO CORRECTIVO`**. El corte de la
derivación (lift ≥ 10) dejó afuera las formas singulares porque son comunes en
el corpus negativo — mantenimiento de vehículos, de software, de ascensores.

**OFICIO** — sustantivos del trabajo que el corpus de NEG no traía: terraza,
baño, hidráulico.

| candidato | recupera | costo (procesos/año que agregaría) |
|---|---|---|
| `MANTENIMIENTO PREVENTIVO` | 4 de 11 | **575** |
| `PREVENTIVO CORRECTIVO` | 4 de 11 | **561** |
| `TERRAZA` | 1 | **0** |
| `BANOS` | 1 | 2 |
| `HIDRAULICO` | 1 | 5 |
| `MANTENIMIENTO CORRECTIVO` | 0 | 47 |
| `SEDE` / `SEDES` | 1 / 0 | 82 / 137 |
| `EDIFICACIONES` | 0 | 19 |
| `IMPERMEABILIZACION`, `ENCHAPE`, `MAMPOSTERIA`, `REPARACION LOCATIVA`, `ADECUACION LOCATIVA`, `HIDROSANITARIO`, `TERRAZAS` | 0 | 0 |

Los 20 candidatos juntos subirían el recall de SOLTEC de **34 a 41 de 59**
(57,6 % → 69,5 %) y harían crecer la cola de 2026 en **802 procesos — unos 3,5
por día hábil adicional**.

Pero **575 de esos 802 vienen de un solo término**, y lo que trae son repuestos
y mantenimiento de vehículos y de estaciones meteorológicas. El reparto no es
parejo: hay candidatos casi gratis (`TERRAZA` 1 a cambio de 0) y candidatos
carísimos.

---

## 5. Energías alternativas — el volumen, antes de proponer nada

En **todo 2026**, territorio + las dos modalidades: **54 procesos** cuyo objeto
nombra solar, fotovoltaico, eólico, biomasa, autogeneración o energía no
convencional. El radar **ya trae 12** de esos 54.

Y están repartidos en **22 familias distintas**. La que más concentra es
`V1.7215` con 7 — **que NEG ya tiene**. Las demás tienen 5, 3, 2, 1.

**No hay una familia de energías alternativas que agregar.** El volumen total
del segmento es de unos 54 procesos al año y no se concentra en ningún código.
Si NEG quiere entrar ahí, la palanca es el **texto**, no las familias — y aun
con el texto perfecto el techo es ~42 procesos nuevos al año.

### Las familias que sí tienen volumen

De lo que hoy NO entra en el universo 2026, por familia:

| familia | no traídos | con texto coincidente | qué es |
|---|---|---|---|
| `V1.7818` | 510 | 20 | mantenimiento de **vehículos** — correctamente afuera |
| `V1.8413` | 466 | 5 | seguros |
| `V1.8111` | 463 | 43 | **software** — correctamente afuera |
| **`V1.7214`** | **385** | **66** | **mejoramiento de vías** ← candidata real |
| `V1.8512`, `V1.9314`, `V1.8510` | 704 | 4 | exámenes médicos |
| `V1.4323` | 336 | 13 | licenciamiento de software |
| **`V1.7315`** | **136** | **9** | **mantenimiento de sistemas de energía eléctrica** ← candidata real |

Las dos candidatas con sentido para NEG son `V1.7214` (vías) y `V1.7315`
(sistemas de energía eléctrica). Las dos son decisión de negocio, no de datos:
`V1.7214` son 66 procesos al año con texto coincidente, y **si la señalización
y la obra vial son el trabajo de NEG es la misma pregunta abierta que dejó
`OBRAS` en el léxico v1.1**.

---

## 6. La muestra para juzgar lo que no se sabe

El universo 2026 (territorio + dos modalidades) son **18.378 procesos**. El
radar trae **2.662 — el 14,5 %**. No trae 15.716.

Para estimar lo que se escapa donde no hay verdad conocida:
**`docs/muestra-no-traidos-100.csv`** — 100 procesos al azar de los 15.716,
con semilla fija (20261113) para que la muestra sea reproducible y auditable.
Columna B vacía para marcar SÍ/NO.

Con 100 juzgados, el margen de error de la proporción es de ±10 puntos al 95 %.
Si marcan 3 relevantes, lo que se escapa está entre ~0 y ~470 procesos al año;
si marcan 15, entre ~1.100 y ~3.600. La diferencia entre esos dos resultados
cambia por completo qué tan urgente es el recall, y es la única forma de saberlo.

---

## 6-bis. Hallazgo colateral — la cola tiene 16 licitaciones repetidas

Al verificar el costo de quitar `DOTACION` apareció que los dos documentos que
cambiaban de veredicto eran **la misma licitación** (SAMC-025-2026 de la
Alcaldía de Chía), una por fase. Medido sobre la cola completa:

| | |
|---|---|
| documentos activos | **129** |
| licitaciones distintas de verdad | **113** |
| documentos sobrantes | **16** |

Son **el 12 % de la cola**: Karen ve la misma licitación dos veces. El
`numero_proceso` lo delata — un documento dice `SAMC-025-2026` y el otro
`SAMC-025-2026 (Manifestación de interés (Menor Cuantía))`.

La causa es conocida y ya está medida: una fila por FASE, y las filas de una
misma licitación **no comparten `id_del_proceso`** (0 de 11.463 cruzan) pero
**sí `id_del_portafolio`** (90,9 %). El colapso de la corrida agrupa por
`id_del_proceso`, así que la fila de manifestación y la de oferta se vuelven
dos documentos.

Lo que confirma que es el trabajo sin desplegar y no un defecto nuevo: los 32
documentos involucrados tienen `radar.fase` en `(sin fase)` y **ninguno** trae
`id_del_portafolio` — los escribió una corrida anterior a la captura de fase y
portafolio. El número con la fase pegada al final tampoco está limpio, que es
lo que hace `separarFasesDeReferencia`.

**No se arregla con un cambio de criterio: se arregla desplegando.** Y una vez
desplegado hay que decidir qué hacer con los 16 ya escritos.

---

## 7. Límites de esta medición

- **El territorio no se pudo verificar en los 372**: el registro de Karen no
  tiene campo de departamento. Su recall de 80,4 % podría ser algo menor si
  alguno estuviera fuera.
- **La comparabilidad de SOLTEC es un juicio, no un dato.** Elegí
  SOLTEC PROYECTOS por territorio, modalidad y objeto; que sus 59 procesos sean
  procesos que NEG «debió ver» es una afirmación de negocio. Al menos 4 de sus
  59 no son trabajo de NEG.
- **Los costos de los candidatos se midieron sobre 2026 completo**, que es la
  ventana del universo consultado. Un año distinto daría números distintos.
- **Nada de esto mide si un proceso traído se habría GANADO.** Recall es
  «¿lo habríamos visto?», no «¿nos habría servido?».

---

## 8. Distribución de valor de lo que el competidor GANA — para calibrar el tope

*Medido el 08-dic-2026 contra `p6dx-8zbt` (procesos) y `jbjy-vk9h` (contratos).
Recalculable con `scripts/sigp/distribucion-valor-competidor.mjs`.*

Giovanny subió hoy el tope de valor de las áreas de interés de SECOP II de
**$600M a $5.000M**, con el objetivo explícito de «llegar al nivel de SOLTEC y
más». Esta sección ancla ese tope a dato medido, no a intuición.

### 8.1 · Las tres cifras, porque el tope no se compara contra la que uno cree

El tope de las áreas de interés es un filtro del **portal de SECOP II**, y el
portal lo compara contra el **valor publicado del proceso** (`precio_base`), no
contra lo que el proceso termina adjudicando ni contra lo que se firma. Así que
hay tres distribuciones distintas, y la que manda para el tope es la primera.

| | n | mínimo | mediana | promedio | **máximo** | suma |
|---|---:|---:|---:|---:|---:|---:|
| **`precio_base`** del proceso ganado | 59 | $ 0 | $ 86.190.283 | $ 243.842.533 | **$ 1.700.000.000** | $ 14.386.709.423 |
| **adjudicado** (`valor_total_adjudicacion`) | 59 | $ 860.000 | $ 82.823.780 | $ 230.899.507 | **$ 1.700.000.000** | $ 13.623.070.884 |
| **firmado** (`valor_del_contrato`) | 62 | $ 5.122.950 | $ 122.421.510 | $ 326.727.747 | **$ 3.438.027.475** | $ 20.257.120.302 |

El `precio_base` en $0 es una fila sola, y es la basura ya documentada en
`secopMapeo.ts` (trampa 8), no un proceso gratis.

El universo son los procesos con `nombre_del_proveedor` exactamente igual al del
competidor (59) y los contratos con `proveedor_adjudicado` igual (62). La
reconciliación de noviembre reportó **58** procesos adjudicados por $13.553M
porque emparejó por NIT más nombre corroborado; acá el emparejamiento es por
nombre exacto y entra un proceso más (~$70M de diferencia). **Las dos cifras son
correctas** — distinto emparejamiento, no distinto hecho. Rango temporal:
adjudicaciones de 2017-04-21 a 2026-07-28, firmas de 2018-11-19 a 2026-08-01.

### 8.2 · Bandas de valor

| banda | adjudicado (n / %) | firmado (n / %) |
|---|---:|---:|
| ≤ $600M | 53 · **89,8 %** | 51 · **82,3 %** |
| $600M – $1.000M | 4 · 6,8 % | 8 · 12,9 % |
| $1.000M – $2.000M | 2 · 3,4 % | 1 · 1,6 % |
| $2.000M – $5.000M | 0 · 0,0 % | 2 · 3,2 % |
| **> $5.000M** | **0 · 0,0 %** | **0 · 0,0 %** |

Cuantiles del lado firmado, que es el más completo: p50 $120.000.000 ·
p75 $391.398.386 · p90 $661.001.048 · p95 $765.158.903 · p99 $3.438.027.475.

### 8.3 · La respuesta directa a la pregunta

> *¿El tope de $5.000M cubre todo lo que el competidor gana, o gana contratos
> por encima de $5.000M?*

**Lo cubre todo. Cero contratos por encima de $5.000M, en las tres
distribuciones.** No hay nada que subir ni que quitar por este motivo.

El tope queda **1,45 veces por encima del contrato más grande que el competidor
ha firmado** ($3.438.027.475) y **2,94 veces por encima del proceso más grande
que ha ganado** ($1.700.000.000). Dicho de otro modo: con $5.000M el objetivo de
«llegar al nivel de SOLTEC y más» ya está cumplido con holgura, y se habría
cumplido también con un tope de **$3.500M**.

Por cobertura de valor, no de conteo:

| tope | adjudicado | firmado |
|---|---|---|
| $600M | 89,8 % de los procesos · **57,0 % del valor** | 82,3 % · **36,9 % del valor** |
| $1.000M | 96,6 % · 77,7 % del valor | 95,2 % · 63,3 % del valor |
| **$5.000M** | **100 % · 100 %** | **100 % · 100 %** |

Ahí está el argumento real de la subida: el tope viejo de $600M dejaba pasar casi
nueve de cada diez procesos del competidor **en conteo**, pero solo **el 37 % de
su plata**. Lo que el tope viejo escondía no era «muchos procesos»: era **los
pocos grandes, que son donde está la facturación**.

### 8.4 · El contrato más grande no lo tapaba el tope — lo tapan el territorio y la modalidad

El mayor contrato del competidor, **$3.438.027.475** firmado el 29-jul-2026 con
CACOM-4, es **Licitación pública Obra Pública en Tolima**. El radar no lo ve, y
el tope no tiene nada que ver:

- **Tolima no está en `DEPARTAMENTOS_NEG`** (Bogotá, Cundinamarca, Boyacá,
  Antioquia).
- **«Licitación pública» no está en `MODALIDADES_INGESTA`** (mínima cuantía,
  menor cuantía con y sin manifestación, régimen especial con ofertas).

Dos puertas independientes, y ninguna es el valor. Es 2,3 veces el siguiente
contrato del competidor y el 17 % de todo lo que ha firmado en su historia. Si
la meta es «el nivel de SOLTEC y más», **subir el tope no alcanza para la pieza
más grande de SOLTEC**: eso sería decisión de territorio y de modalidad, que es
otra conversación y no es esta.

### 8.5 · Lo que cuesta la subida, para que la decisión tenga las dos caras

En el universo del radar —las tres familias, los cuatro departamentos, las
cuatro modalidades— en los 12 meses del 08-dic-2025 al 08-dic-2026:

| banda de `precio_base` | procesos en 12 meses |
|---|---:|
| > $1M y ≤ $600M (lo que ya entraba) | **5.290** |
| **> $600M y ≤ $5.000M (lo que agrega la subida)** | **686** |
| > $5.000M (lo que seguiría afuera) | 57 |

La subida agrega **686 procesos al año, +13,0 %** sobre los 5.290 que ya
entraban. Esa cifra es **antes del léxico**: para los correos del portal de
SECOP II es el número de alertas extra tal cual (unas 57 más al mes), porque el
portal no tiene léxico; para la cola de Karen el léxico la reduce después, y
cuánto no se midió acá.

Quitar el tope del todo agregaría **57 más** (+1,1 %), y son los que por tamaño
difícilmente son de una MiPyme.

### 8.6 · La brecha de facturación, como contexto (cifras ya medidas, no recalculadas)

De `docs/reconciliacion-competidor.md` (medición de noviembre, PR #302), sin
volver a medirlas:

| | competidor | NEG | brecha |
|---|---:|---:|---:|
| histórico FIRMADO | $ 20.257.120.302 (62) | $ 1.683.399.411 (23) | **12,0 ×** |
| histórico ADJUDICADO | $ 13.553.188.210 (58) | $ 1.176.447.833 (24) | 11,5 × |
| ventana 12 m FIRMADO | $ 7.615.612.078 (9) | $ 117.509.163 (2) | **64,8 ×** |
| ventana 12 m ADJUDICADO | $ 3.361.228.906 (7) | $ 104.944.350 (2) | 32,0 × |

Las razones por las que ADJUDICADO y FIRMADO no coinciden —conjunto, campo,
reloj y cobertura distintos— están en esa misma medición y no se repiten acá.
Las brechas son aritmética sobre esas cifras citadas.

### 8.7 · La recomendación, con número

**Dejar el tope en $5.000M.** Cubre el 100 % de lo que el competidor gana con
45 % de margen sobre su contrato más grande, y cuesta 686 procesos al año
(+13,0 %) en el universo del portal.

Lo que **no** se recomienda, y por qué:

- **Quitar el tope**: agrega 57 procesos al año que por tamaño no son de una
  MiPyme, y no hay un solo caso del competidor que lo justifique.
- **Bajarlo a $3.500M**: cubriría igual el 100 % medido, pero el margen sobre el
  máximo se reduce a 1,8 % y el primer contrato grande del competidor por encima
  de eso rompería el tope. No vale el ahorro.

**Giovanny decide.** Lo que esta medición entrega es la distribución; el tope es
decisión de negocio.

### 8.8 · Límites de esta sección

- **El emparejamiento es por nombre exacto**, no por NIT. Lo ganado en consorcio
  o bajo otra grafía no aparece, y el lado adjudicado es un **piso** por la
  misma razón ya documentada: el NIT del adjudicado viene vacío en el 52,7 % de
  las filas adjudicadas del conjunto.
- **«Lo que gana» no es «lo que factura»**: un contrato firmado puede crecer con
  adiciones (`ultima_actualizacion` existe como campo) y puede no ejecutarse
  completo. De los 62 contratos, 26 están terminados, 18 modificados, 10
  cerrados, 4 en ejecución, 3 aprobados y 1 suspendido.
- **El tope es del portal, no del código.** Nada de esta sección se implementa:
  `src/` no se tocó y el radar no tiene tope de valor por arriba.
- **Los 686 son del universo sin léxico.** No son 686 filas que lleguen a la
  bandeja.
