# Área de interés de NEG en SECOP II — qué corregir y qué activar

*Medido el 7-dic-2026 sobre `p6dx-8zbt` (datos abiertos, sin credenciales).
Ventana de los conteos del radar: publicación entre el 7-dic-2025 y el 7-dic-2026
(365 días), territorio y modalidades de ingesta del radar, léxico v1.1 (43
términos, negativo `SOFTWARE`). Las cifras de los procesos ganados son del
histórico completo.*

Este documento es el insumo para que una persona **corrija y active** el área de
interés en el portal de SECOP II. **No configura nada.** Su propósito es que el
feed oficial de oportunidades coincida con lo que el radar del panel ya busca.

---

## 0. El estado de partida, y por qué importa

La entidad tiene **una sola** área de interés ("mantenimiento", ref 721015),
**inactiva**, con **15 códigos**, todos de la familia 72, todos escritos a nivel
de **clase** (terminan en `00`):

`72101500 · 72102900 · 72103300 · 72151400 · 72151500 · 72151900 · 72152000 ·
72152200 · 72152300 · 72152400 · 72152500 · 72152600 · 72152700 · 72153200 ·
72153900`

Perfil de valor: COP, mínimo $20.000.000, máximo **$600.000.000**. Sin filtro
geográfico.

Frente a eso, el radar acepta **familias enteras** (`V1.7210`, `V1.7215`,
`V1.8110`) más tres clases con adjudicación probada. La lista de SECOP es un
subconjunto estrecho de lo que el radar acepta, y **no tiene nada de la familia
81 ni de las tres clases**. Medido sobre los 6.212 procesos con código que el
radar persiste en la ventana:

| si SECOP empareja… | cubre | denominador |
|---|---|---|
| por **código exacto** de 8 dígitos | 2.631 (42,4 %) | 6.212 persistidos con código |
| por **clase** (6 dígitos) | 3.639 (58,6 %) | 6.212 persistidos con código |

Y sobre los **24 procesos que NEG ganó** (todos con código): los 15 códigos
cubren 5 por código exacto (20,8 %) y 15 por clase (62,5 %); el radar reconoce
22 de 24 (91,7 %).

> ⚠ **Hay una pregunta que este documento no puede cerrar y que cambia la
> lectura de la tabla de arriba:** si SECOP II empareja una clase (`72101500`)
> con los procesos cuyo código es un producto de esa clase (`72101507`). Los 15
> códigos están escritos a nivel de clase, y en el dataset 1.247 persistidos
> llevan exactamente `72101500` pero **300 llevan `72101507`**, 154
> `72101511` y 107 `72101506` (todos de la clase `721015`). Si el feed empareja
> solo exacto, la lista actual cubre el 42,4 % de lo que el radar ve; si
> empareja por clase, el 58,6 %. **A confirmar por la persona que activa:**
> tras activar el área, mirar si el feed trae un proceso con un código de
> producto (p. ej. `72101507`) bajo una clase listada. Hasta entonces, las dos
> columnas de la tabla de arriba son el rango.

---

## 1. UNSPSC a añadir

Reglas que se aplicaron (y que no se negocian en este documento):

* El criterio de inclusión de `FAMILIAS_RUP_NEG` / `CLASES_CON_ADJUDICACION_NEG`
  (`src/utils/sigp/secopMapeo.ts`): **una clase entra cuando NEG ganó un proceso
  bajo ese código**. Lo que sigue se separa en **evidencia** (hay proceso ganado,
  con su id) y **candidato a confirmar** (se midió volumen, no hay proceso
  ganado).
* El código va a nivel de **clase**, rellenado con `00`, como los 15 existentes.
* **Descripciones.** Salen del campo *Nombre Clase* del dataset *SECOP I —
  Procesos de Compra Pública* (`f789-7hwg` en datos.gov.co), consultado el
  7-dic-2026. Es la nomenclatura UNSPSC en español que publica Colombia Compra
  Eficiente, **no** el selector del portal de SECOP II: el nombre que muestre el
  selector puede variar en la redacción.
* Los conteos "persistidos" son procesos que el radar **hoy** guarda (veredicto
  `si` o `probable`) en la ventana; "con texto" es cuántos de ellos además
  coinciden con el léxico. Denominador general: 43.905 procesos distintos del
  territorio en las 4 modalidades de ingesta.

### 1.A Evidencia — NEG ganó un proceso bajo esta clase

| código | descripción | proceso que NEG ganó | volumen en la ventana | estado en el radar hoy |
|---|---|---|---|---|
| `81101500` | Ingeniería civil | `CO1.REQ.3642877` (ICBF-MC-027-2022-BOG, mantenimiento preventivo de cubiertas y fachadas, mínima cuantía, $97,0 M presupuesto) | 693 persistidos, 255 con texto | entra por familia `V1.8110` |
| `81101700` | Ingeniería eléctrica y electrónica | `CO1.REQ.7172461` (MC 033 DE 2024, mantenimiento de subestación eléctrica, $34,6 M) | 195 persistidos, 13 con texto | entra por familia `V1.8110` |
| `81102400` | Ingeniería de transmisión de energía eléctrica | `CO1.REQ.10971056` (MC-BYC-CGAFE-027-2026, subestación eléctrica, Boyacá, $32,0 M) | 6 persistidos, 1 con texto | entra por familia `V1.8110` |
| `72153700` | Servicios de instalación, mantenimiento y reparación de equipos y construcción de parqueaderos | `CO1.REQ.10948970` (MC-RDC-CFAFC-0011-2026, mantenimientos preventivos y correctivos, $99,99 M) | 3 persistidos, 3 con texto | entra por familia `V1.7215` |
| `31162800` | Ferretería en general | `CO1.REQ.10436652` y `CO1.REQ.11131667` (UNAL, "elementos de ferretería para las adecuaciones", régimen especial) | 137 persistidos, 56 con texto | entra por clase adjudicada (`CLASES_CON_ADJUDICACION_NEG`) |
| `30171700` | Productos de cristal | `CO1.REQ.7128283` (MC-DC-CEET-110-2024, adecuación de ambientes formativos, $129,8 M) | 3 persistidos, 0 con texto | entra por clase adjudicada |
| `83101800` | Servicios eléctricos | acreditación **heredada**, no reproducida: ver nota | 29 persistidos, 3 con texto | entra por clase adjudicada |
| `73152100` | Servicios de mantenimiento y reparación de equipo de manufactura | `CO1.REQ.11024325` (UNAL-BOG-2026-ING-3723, mantenimiento de UPS, régimen especial) | 246 fuera de familia, **15 con texto** | **el radar NO la acepta hoy** |
| `70171700` | Riego | `CO1.REQ.9012709` (MC-RDC-CFAFC-0019-2025, mantenimiento de red hidrosanitaria, $141,4 M) | 22 fuera de familia, **3 con texto** | **el radar NO la acepta hoy** |

Notas de la tabla:

* **`83101800`.** El docblock de `CLASES_CON_ADJUDICACION_NEG` acredita la clase
  con un proceso de "mantenimiento correctivo y preventivo de la subestación
  eléctrica" bajo `V1.83101800`. **No pude reproducirlo:** ninguna de las 24
  filas que NEG ganó trae ese código. La descripción coincide con
  `CO1.REQ.10971056`, que hoy aparece bajo `V1.81102400`. Puede haber cambiado
  el código en el origen o ser otro proceso. **Quien la agregue a SECOP debería
  poder nombrar el proceso** — conviene que el dueño del radar confirme cuál es
  antes de dar por buena la evidencia.
* **`73152100` y `70171700` tienen evidencia pero ruido.** Cumplen el criterio
  (hay proceso ganado) y **ninguna de las dos está en el radar**: NEG las ganó y
  el filtro de familias las rechazó (`codigo_fuera_de_familia`). Pero traen
  volumen sin relación con el trabajo de NEG: de las 246 de `731521`, solo 15
  (6,1 %) coinciden con el léxico; de las 22 de `701717`, 3 (13,6 %). Agregarlas
  a SECOP sin agregarlas al radar crea divergencia; agregarlas al radar es un
  cambio de criterio. **Es decisión de Giovanny** (§6).
* Las clases `72101500`, `72102900`, `72153200` —en la lista actual— ya tienen
  su evidencia: p. ej. `CO1.REQ.3045097`, `CO1.REQ.7161888` y
  `CO1.REQ.5183453`. **No son altas**, pero son las que sostienen que la lista
  actual no se toque.

### 1.B Candidatos a confirmar — volumen medido, sin proceso ganado

Entre los que el radar **ya acepta por familia** y SECOP todavía no lista
(el feed se queda corto frente al radar):

| código | descripción | persistidos en la ventana | con texto | por qué es candidato |
|---|---|---|---|---|
| `72151300` | Servicios de pintura e instalación de papel de colgadura | 20 | 16 (80 %) | casi todo lo que trae coincide con el léxico |
| `72151100` | Servicios de construcción de plomería | 40 | 19 (47,5 %) | idem; hidrosanitario es trabajo de NEG |
| `72153100` | Servicios de construcción de facilidades atléticas y recreativas | 34 | 20 (58,8 %) | adecuación de escenarios; el radar ya los toma |

Regla usada para este grupo: **al menos 15 con texto y al menos 40 % con
texto**. Quedaron fuera por la regla y valen mención: `72151200` HVAC (59
persistidos, 18 con texto, 30,5 %) y `72153600` terminado interior y remodelación
(56, 11, 19,6 %).

Entre los que el radar **hoy rechaza** por código y que su texto sí coincide con
el léxico (candidatos de **cambio de criterio**, no de alineación):

| código | descripción | fuera de familia (total) | con texto | mediana de valor (con texto) | con texto sobre $600 M |
|---|---|---|---|---|---|
| `72121400` | Servicios de construcción de edificios públicos especializados | 185 | 116 (62,7 %) | $209,5 M | 29 |
| `72121100` | Servicios de construcción de edificios comerciales y de oficina | 41 | 27 (65,9 %) | $318,8 M | 3 |
| `95121700` | Edificios y estructuras públicos | 45 | 30 (66,7 %) | $82,5 M | 4 |
| `95122000` | Edificios y estructuras hospitalarias | 15 | 15 (100 %) | $569,3 M | 4 |

La familia `7212` es **donde se concentran los escapados del SENA** (§2) y de
varias adecuaciones del competidor comparable. Que sea la candidata más fuerte no
la hace evidencia: **NEG no tiene un proceso ganado bajo `7212`**.

**No se recomiendan, aunque tengan volumen:**

| código | descripción | total | con texto | por qué no |
|---|---|---|---|---|
| `72141000` | Servicios de construcción de autopistas y carreteras | 606 | 107 (17,7 %) | obra vial pesada; es la misma pregunta abierta que dejó `OBRAS` en el léxico v1.1 y que `docs/recall-radar.md` §5 ya marcó como decisión de negocio. 19 de los 107 con texto superan $600 M |
| `72141100` | Servicios de pavimentación y superficies de edificios de infraestructura | 365 | 112 (30,7 %) | idem; 35 de los 112 superan $600 M |
| `72102100` | Control de plagas (ya dentro de `V1.7210`) | 348 | 27 (7,8 %) | fumigación; no es trabajo de NEG y es el 5,6 % de todo lo que el radar persiste |

Lo que se midió y **no** dio una familia nueva: `7315` (excepto `731521`, arriba)
y `95xxxx` fuera de edificaciones traen volumen sin texto (p. ej. `951116` vías de
tráfico abierto, 11 con texto de 78).

---

## 2. Los procesos que se escaparon

### 2.1 SENA — no hay "dos"; el dataset muestra otra cosa

El relevo habla de "los dos procesos del SENA que se escaparon por
`codigo_fuera_de_familia`". **No están registrados en `docs/` y el dataset no
muestra exactamente dos.** Medido sobre la entidad SENA (NIT `899999034`, todas
sus regionales y centros) en territorio y las 4 modalidades, **histórico
completo**:

* 10.020 procesos distintos.
* **331 de 10.020 (3,3 %)** caen por `codigo_fuera_de_familia` **con texto
  coincidente**. Ese es el número real de lo que el léxico veía y el filtro de
  código descartó.
* **43 de esos 331 (13,0 %)** se publicaron en la ventana de 12 meses.
* Por familia (de los 331): `7212` 48 · `8014` 17 · `8011` 15 · `6010` 10 ·
  `3912` 9 · `9314` 8 · `3018` 7 · `3019` 6 · `7017` 6 · otras. **La mayor parte
  es ruido de ferretería, personal y logística** que coincide con el léxico por
  palabras como `MANTENIMIENTO INFRAESTRUCTURA`.

Si se acota a **obra de adecuación en familias de construcción** (`7212`, `7214`,
`7315`, `7017`, `95xx`) dentro de la ventana, quedan **4 filas, 3 referencias**:

| id | referencia | código | valor | objeto |
|---|---|---|---|---|
| `CO1.REQ.10550680` | MC-ANT-CFDCM-074-2026 | `72121103` | $63.043.531 | adecuación de baterías sanitarias, Itagüí (Antioquia) |
| `CO1.REQ.11074716` y `CO1.REQ.11108635` | SAMC_ANT_CRNR_032_2026 | `72121500` | $176.994.749 | adecuación de la PTAR doméstica del Centro de los Recursos Naturales Renovables |
| `CO1.REQ.10758491` | MC-ANT-CSS-0019-2026 | `73152103` | $108.000.000 | mantenimiento preventivo y correctivo de la torre de trabajo seguro |

**Dos de esas tres referencias son de la familia `7212`**
(MC-ANT-CFDCM-074-2026 y SAMC_ANT_CRNR_032_2026), y esa es la lectura más
plausible de "los dos". **Es una inferencia mía, no una confirmación:** el
enunciado no trae ids ni el dataset da un corte que produzca exactamente dos sin
elegirlo yo. Quien conserve el relevo original debería cotejar sus ids con esta
tabla. Hay además un tercer proceso del mismo patrón con otro código:
`CO1.REQ.10588736` (MC_ANT_CRNR_021_2027, `83101506`, mismo valor
$176.994.749, adecuación de la PTAR).

Todos son de **Antioquia**, territorio que el radar abrió el 4-dic-2026.

### 2.2 Los procesos que NEG ganó

24 procesos distintos en el dataset hoy (24 filas; `docs/recall-radar.md` §2
contaba 23). Ninguno supera los **$142.147.019** de presupuesto, y uno
($6.011.508) queda **por debajo del piso de $20 M** del perfil.

| id | código | ¿exacto en el área? | ¿clase en el área? | radar |
|---|---|---|---|---|
| `CO1.REQ.10436652` | 31162800 | no | no | clase adjudicada |
| `CO1.REQ.10948970` | 72153702 | no | no | familia |
| `CO1.REQ.10971056` | 81102400 | no | no | familia |
| `CO1.REQ.11024325` | 73152108 | no | no | **no** |
| `CO1.REQ.11131667` | 31162800 | no | no | clase adjudicada |
| `CO1.REQ.1606223` | 72153209 | no | sí | familia |
| `CO1.REQ.3045097` | 72101500 | **sí** | sí | familia |
| `CO1.REQ.3114073` | 72101510 | no | sí | familia |
| `CO1.REQ.3244361` | 72101500 | **sí** | sí | familia |
| `CO1.REQ.3386179` | 72101507 | no | sí | familia |
| `CO1.REQ.3436091` | 72101507 | no | sí | familia |
| `CO1.REQ.3642877` | 81101500 | no | no | familia |
| `CO1.REQ.5040439` | 72101500 | **sí** | sí | familia |
| `CO1.REQ.5086052` | 72101507 | no | sí | familia |
| `CO1.REQ.5183453` | 72153200 | **sí** | sí | familia |
| `CO1.REQ.5222618` | 72101507 | no | sí | familia |
| `CO1.REQ.7128283` | 30171706 | no | no | clase adjudicada |
| `CO1.REQ.7161888` | 72102900 | **sí** | sí | familia |
| `CO1.REQ.7172461` | 81101701 | no | no | familia |
| `CO1.REQ.7326929` | 72101507 | no | sí | familia |
| `CO1.REQ.7327245` | 72101507 | no | sí | familia |
| `CO1.REQ.8562890` | 72101507 | no | sí | familia |
| `CO1.REQ.9210251` | 72102905 | no | sí | familia |
| `CO1.REQ.9012709` | 70171701 | no | no | **no** |

Lectura: **5 de 24 por código exacto, 15 de 24 por clase, 22 de 24 en el
radar**. Los 9 que no entran ni por clase son **toda la familia 81** (3), las
tres clases adjudicadas (3 procesos: ferretería ×2, cristal), `72153702`,
`73152108` y `70171701`. Y 7 de los 24 llevan `72101507`, un código de producto
bajo la clase `721015` que SECOP lista como `72101500`: es el caso que decide
la duda del §0.

### 2.3 El competidor comparable

La identidad está en `docs/recall-radar.md` §2(b) y no se repite aquí. Medido
sobre sus procesos en territorio y las 4 modalidades, histórico completo:
**55 procesos distintos** (el documento citado contaba 59, con otro corte de
modalidades).

| señal | n |
|---|---|
| `codigo_en_familia` | 32 de 55 (58,2 %) |
| `codigo_fuera_de_familia` | **23 de 55 (41,8 %)** |

De los 23, **10 coinciden con el léxico**; los 13 restantes son conos, carpas,
bici-parqueaderos, consultoría, personal temporal. Los 10 con texto:

| id | código | valor | objeto |
|---|---|---|---|
| `CO1.REQ.1499206` | 72121008 | $86,2 M | caseta de almacenamiento de cilindros de gases |
| `CO1.REQ.6891802` | 72121008 | $419,4 M | mantenimiento de instalaciones |
| `CO1.REQ.7121475` | 72121400 | $140,5 M | cubiertas y puntos de anclaje |
| `CO1.REQ.8287305` | 72141510 | $627,4 M | mantenimientos de bienes inmuebles a todo costo |
| `CO1.REQ.2508287` | 80111600 | $80,0 M | adecuación y mantenimiento de edificaciones |
| `CO1.REQ.5207209` | 80101600 | $135,7 M | intervención y adecuación de salones comunales |
| `CO1.REQ.579708` | 30151500 | $41,7 M | cubierta móvil |
| `CO1.REQ.6437014` | 30171500 | $69,0 M | mantenimiento del sistema hidráulico |
| `CO1.REQ.7316755` | 31211700 | $80,0 M | intervención y adecuación |
| `CO1.REQ.8507413` | 30181500 | $440,0 M | adecuación de baños y pocetas |

**Esta cifra no reconcilia con `docs/recall-radar.md`** (allí: 10 por código, de
los cuales 3 con texto, sobre 59). La contabilidad del documento es secuencial
por "puertas" y esta es por señal sobre el histórico; no intenté cuadrarlas. Lo
que sí es consistente: **construcción y adecuación bajo `7212` aparece de nuevo**
(3 de los 10), y **ninguno** de esos 23 códigos está en los 15 de SECOP ni en las
familias del radar (es la definición de `codigo_fuera_de_familia`).

---

## 3. El tope de $600.000.000

Todas las cifras son sobre `precio_base` como el radar lo lee
(`presupuesto_oficial`; 3 persistidos sin presupuesto utilizable quedan fuera).

### 3.1 Lo que el radar ya persiste (4 modalidades, territorio, 12 meses)

| | n | denominador |
|---|---|---|
| **por encima de $600 M** | **751** (12,0 %) | 6.235 persistidos con presupuesto |
| por debajo de $20 M | 1.004 (16,1 %) | 6.235 |
| por encima de $600 M, **solo los que además coinciden con el léxico** | 342 (14,9 %) | 2.291 persistidos con texto y presupuesto |
| por debajo de $20 M, solo con léxico | 199 (8,7 %) | 2.291 |

Los 751 que superan el tope: **mínimo $601.606.046 · mediana $1.099.054.000 ·
máximo $79.009.606.259.** Por modalidad: menor cuantía 546, régimen especial 205.
Por banda:

| banda | n | denominador |
|---|---|---|
| $600 M – $1.000 M | 332 (44,2 %) | 751 |
| $1.000 M – $2.000 M | 285 (37,9 %) | 751 |
| $2.000 M – $5.000 M | 77 (10,3 %) | 751 |
| más de $5.000 M | 57 (7,6 %) | 751 |

Concentración: AEROCIVIL 148, Fuerza Aeroespacial 29, Armada (base naval Bogotá)
17, Instituto de Deportes de Medellín 17, Empresa de Desarrollo Urbano de
Medellín 16, DIMAR 16, TierraSua 15, EAG 15 (de los 751).

Los más grandes, uno por uno:

| valor | proceso | código | entidad | objeto |
|---|---|---|---|---|
| $79.009.606.259 | CONVOCATORIA PUBLICA 003-2026 | 81101500 | E.S.E. Hospital San Rafael (Antioquia) | construcción de la infraestructura física |
| $32.112.252.170 | SPO-004-2026 | 72101500 | EDURHA Carepa (Antioquia) | contrato de obra, "mejoramientos" (texto truncado en la fuente) |
| $30.439.837.312 | SA 026 DE 2026 FRR | 72151605 | Fondo Rotatorio de la Registraduría | plataforma tecnológica (ruido) |
| $28.824.173.208 | IPU-INC-028-2025 | 81101600 | Imprenta Nacional | solución de impresión (ruido) |
| $24.169.569.900 | IA 11 DE 2026 | 72153102 | EDU Medellín | recreo deportivo y espacio público |
| $22.356.359.453 | IA 14 DE 2026 | 72153900 | EDU Medellín | jardín infantil y espacio público |
| $21.501.088.683 | IA 20 DE 2025 | 72153900 | EDU Medellín | institución educativa y espacio público |
| $17.506.087.589 | IP-015-2026 | 72152400 | Empresa de Desarrollo Sostenible | "No definido" |

**No son pocos (751): lo que hay en la cola alta no es trabajo de NEG de hoy.**
Los mayores valores son obra nueva, plataformas tecnológicas y obra pública; la
mediana de $1.099 M es 7,7 veces el mayor presupuesto de un proceso que NEG ha
ganado.

### 3.2 Lo que NEG ha ganado

De los 24 procesos ganados: **mínimo $6.011.508 · máximo $142.147.019**, ninguno
sobre $600 M (0 de 24) y **1 de 24 (4,2 %) bajo el piso de $20 M**
(`CO1.REQ.8562890`). El tope de $600 M no ha cortado nada que NEG haya ganado; el
piso de $20 M sí cortó uno.

### 3.3 Licitación pública — fuera de la ingesta del radar

El feed de SECOP **no está limitado a las 4 modalidades del radar**. Medido en el
mismo territorio y ventana sobre `Licitación pública` y `Licitación pública Obra
Publica`, pasadas por el mismo criterio: 2.972 procesos, 577 persistidos, 576 con
presupuesto. **548 de 576 (95,1 %) superan los $600 M**; valores: mínimo
$478.921.086 · mediana $2.912.809.735 · máximo $2.102.363.748.802. **Con el tope
de $600 M el feed oficial deja afuera casi toda la licitación pública del
territorio, que es justo la contratación grande.** Si Giovanny quiere facturar
más, esta es la parte del universo que hoy no ve por construcción.

Volumen por código sin pasar por léxico (todas las modalidades, **filas**, no
procesos; incluye contratación directa y otras): `V1.7210` 1.175 de 12.743
(9,2 %) · `V1.7215` 589 de 5.389 (10,9 %) · `V1.8110` 1.025 de 8.896 (11,5 %) con
`precio_base` > $600 M.

### 3.4 Qué mover, con la cifra al lado

No se decide aquí. Lo que cada tope recupera de los 751 del §3.1:

| tope | recupera | denominador |
|---|---|---|
| $1.000 M | 332 (44,2 %) | 751 |
| $2.000 M | 617 (82,2 %) | 751 |
| $5.000 M | 694 (92,4 %) | 751 |
| sin máximo | 751 + las licitaciones del §3.3 | — |

Y el piso: bajar el mínimo de $20 M recupera hasta 1.004 persistidos (16,1 %),
199 con léxico (8,7 %).

---

## 4. Territorios a marcar

| territorio | estado |
|---|---|
| Bogotá D.C. | marcar |
| Cundinamarca | marcar |
| Boyacá | marcar |
| Antioquia | marcar |
| **"La costa"** | **pendiente: Giovanny debe confirmar cuáles departamentos.** No se mide ni se decide aquí. |

Son los cuatro de `DEPARTAMENTOS_NEG` (`src/utils/sigp/semaforo.ts`). Bogotá y
Cundinamarca son además `ZONA_PRINCIPAL`; Boyacá y Antioquia entraron el
4-dic-2026. El perfil actual de SECOP **no tiene filtro geográfico**: marcar los
cuatro lo estrecha al territorio del radar. Si se agrega la costa, el radar
tendría que agregarla a `DEPARTAMENTOS_NEG` en el mismo cambio (§5).

---

## 5. Qué dejar por fuera, y por qué

* **`SOFTWARE` (negativo del léxico).** El feed de SECOP **no tiene negativos**:
  una lista de códigos no puede decir "mantenimiento, pero no de software". Lo
  único que se puede hacer del lado de SECOP es **no marcar** las familias donde
  vive: `8111` (servicios informáticos: 117 con texto de 1.098 fuera de familia
  en la ventana, es decir ruido con coincidencia en el léxico) y `4323`
  (software). `8110` —ingeniería— **sí** va; `8111` **no**. La diferencia está en
  el cuarto dígito y es fácil de equivocar al marcar a mano: la persona que
  active debe verificar que no quedó `8111xxxx`. (Hay además un pequeño efecto
  del negativo en el radar: 1 proceso `texto_vetado` de 43.905 en la ventana.)
* **Control de plagas (`72102100`)**, 348 persistidos, 27 con texto (7,8 %): ruido
  que la familia `7210` trae al radar.
* **Vías pesadas (`7214`)**: ver §1.B. Hasta que Giovanny diga si la obra vial es
  trabajo de NEG, no entran.
* **Mantenimiento de vehículos (`7818`), seguros (`8413`), gerencia de proyectos
  (`8010`), personal temporal (`8011`)**: coinciden con el léxico por la palabra
  `MANTENIMIENTO` o `INFRAESTRUCTURA` (74, 33, 108 y 57 con texto fuera de
  familia en la ventana) y son otro oficio.
* **Contratación directa y "solicitud de información":** el feed de SECOP las
  puede mostrar; el radar no las ingiere. No se midió cuánto del feed oficial son
  modalidades que el radar descarta por diseño.

---

## 6. La condición: SECOP y radar iguales

**El área de interés de SECOP y el filtro de familias del radar tienen que
quedar iguales.** Si una lista cambia y la otra no, el feed oficial y el radar
empiezan a divergir **en silencio**: nada falla, solo dejan de ver lo mismo.

La divergencia **ya existe**: el radar acepta 3 familias completas (55 clases
con volumen en la ventana, ver Anexo) y SECOP lista 15 códigos; el radar acepta
tres clases y SECOP ninguna.

Del lado del panel, **la lista se cambia en un solo archivo**:
`src/utils/sigp/secopMapeo.ts`, constantes `FAMILIAS_RUP_NEG` y
`CLASES_CON_ADJUDICACION_NEG` (con el docblock que explica el criterio). El
territorio está en `src/utils/sigp/semaforo.ts` (`DEPARTAMENTOS_NEG`), las
modalidades en `src/utils/sigp/secopConsulta.ts` (`MODALIDADES_INGESTA`). El
codebase `radar` (`functions-radar/`) empaqueta ese código: **cambiar el criterio
del radar exige build y despliegue con la aprobación de siempre**, y este
documento no hace ninguno.

Hay dos formas de dejarlas iguales, y elegir una es decisión de Giovanny:

1. **SECOP se acerca al radar.** Listar en SECOP todas las clases que el radar
   acepta (Anexo). Es lo más simple y lo que más se parece a "iguales", pero
   trae a SECOP las clases ruidosas (`721021` plagas, etc.).
2. **El radar se acerca a SECOP.** Cambiar `FAMILIAS_RUP_NEG` (familias enteras)
   por una lista de clases. Recorta ruido en las dos partes, pero es un cambio de
   criterio del radar con riesgo de recall: los 22 de 24 ganados que hoy entran
   dependen de las familias.

Cualquiera sea la elección, **si quedan excepciones deliberadas** (una clase que
el radar acepta y SECOP no, o al revés), deben quedar **escritas con su motivo**
junto a las constantes de `secopMapeo.ts`, no en la memoria de quien configuró
el portal.

---

## 7. Cómo se recalcula

```
npx vitest run --config vitest.areas-interes.config.ts
```

Desde la raíz de `sst-panel-web`. Corre `scripts/sigp/areas-interes-secop.pozo.ts`,
que pasa las filas por `ingerirSecop()` (el criterio **real**; no reimplementa
nada) y no entra a `npm test` (no se llama `*.test.ts` y tiene su propia config).
Tarda entre 1 y 6 minutos según Socrata. Imprime fecha, ventana, versión del
léxico, controles de acentos y cada cifra con su denominador.

Para incluir al competidor comparable, pasar su nombre **por variable de
entorno** (el script no lo contiene y no lo imprime):

```
COMPETIDOR_NOMBRE="<nombre de docs/recall-radar.md>" npx vitest run --config vitest.areas-interes.config.ts
```

⚠ **Trampa de acentos (SoQL).** Un literal con tilde mal construido devuelve 0
filas **sin error**. El script usa los literales de `secopConsulta.ts` y
**imprime conteos de control** por departamento y modalidad al principio: si
alguno da 0, es la tilde, no la realidad. Si cambia una cifra de este documento,
primero mirar esos controles.

Dos cosas que envejecen: la **ventana** (los conteos son de los 365 días
anteriores a la corrida) y los **nombres UNSPSC** (vienen de un dataset de SECOP
I, no de un catálogo versionado).

---

## 8. Lo que NO decidió este documento

* **El alcance final de los códigos lo confirma Giovanny.** Esto es una lista
  medida, no una configuración aprobada. Los **candidatos** (§1.B) van marcados
  como candidatos porque no hay proceso ganado que los respalde.
* **Las dudosas están marcadas como dudosas:** `83101800` (evidencia heredada que
  no pude reproducir), `73152100` y `70171700` (evidencia pero ruido, y el radar
  no las acepta), y todo `7212`/`95xx` (volumen sin proceso ganado).
* **Qué departamentos de la costa** — o si se agrega alguno. No se midió.
* **Cuál de las dos formas** de dejar SECOP y el radar iguales (§6).
* **El tope y el piso del perfil** (§3.4). El documento da lo que cada uno corta,
  no cuál poner.
* **Si SECOP empareja por clase o por código exacto** (§0). Lo resuelve mirar el
  feed una vez activada el área.
* **Si "los dos procesos del SENA"** son los dos de la familia `7212` de §2.1.
  Hipótesis, no confirmación.
* **Si las cifras del competidor** deben cuadrar con las de
  `docs/recall-radar.md` (§2.3). No las reconcilié.

---

## 9. Telecom / familia 43

*Medido el 7-dic-2026 sobre `p6dx-8zbt`, con el mismo criterio y la misma
ventana que el resto del documento (365 días, 4 modalidades del radar, léxico
v1.1). A diferencia de §1–§8, **esta medición trae todo el país** y separa el
territorio NEG en el cliente con `esTerritorioNeg()` (Bogotá, Cundinamarca,
Boyacá, Antioquia). Se controló: el conteo de territorio del servidor y el del
cliente coinciden (1.761 filas en la ventana). Cada cosecha se compara con
`count(*)` y la prueba falla si la cosecha queda truncada.*

*Unidad de conteo: el **id del proceso** (`CO1.REQ.…`), igual que el radar. Un
mismo proceso de la entidad aparece con un id por fase; donde importa se da
también el conteo de referencias distintas (entidad + número).*

### 9.0 Lo primero: lo que el radar ve, y lo que NO ve

**El radar decide la familia solo por el código principal**
(`codigo_principal_de_categoria`). Los códigos secundarios
(`categorias_adicionales`) están marcados en `secopMapeo.ts` como «la familia se
decide por la principal» y **no se miran**. Esto cambia la lectura del caso que
motivó la medición.

**Verificación de `FONDIGER-SA-MC-003-2026` contra el dato.** El proceso existe
como **dos ids**, y el radar descarta los dos:

| id | publicado | código principal | secundarios | señal del radar |
|---|---|---|---|---|
| `CO1.REQ.11216558` | 23-oct-2026 | `43222600` | (ninguno) | `codigo_fuera_de_familia` → **no** |
| `CO1.REQ.11452254` | 1-dic-2026 | `72141100` | `43221700`, `43222600`, `43222900`, `72103300` | `codigo_fuera_de_familia` → **no** |

* Bogotá, selección abreviada de menor cuantía (entra a la ingesta),
  $472.816.570 en los dos.
* **La instrucción 12 dice que este proceso «hoy sí se captura, por `72103300`».
  Contra el dato, eso es falso para el radar:** `72103300` es un código
  *secundario* y el radar no lo mira. El principal es `72141100` (familia
  `7214`, fuera de `FAMILIAS_RUP_NEG`).
* El principal **cambió entre las dos fases** (`43222600` → `72141100`).
* Lo que no se pudo medir: si el **feed de SECOP II** lo trae por tener
  `72103300` entre los adicionales. Eso depende de cómo empareja el portal
  (ver §0, la duda abierta) y no está en datos abiertos. La afirmación puede ser
  verdadera para el feed y falsa para el radar. **Son dos cosas distintas.**

### 9.1 Los cinco puntos de la instrucción

**Definiciones.** «Telecom 43» = algún código `4322xx` (clase de equipo de red y
telefonía), como principal o secundario. «Léxico de telecom» = en nombre o
descripción normalizados (sin tildes): **fuerte** = `TORRE(S)`,
`TELECOMUNICACION(ES)`, `ANTENA(S)`, `LINEA(S) DE VIDA`; **débil** = `RED(ES)`,
`MONITOREO` (ambiguos: red de datos de TI, monitoreo de vehículos). Se
reportan separados para no inflar la señal. Este léxico lo define la medición;
**no es** el léxico de NEG.

**(1) Procesos 4322xx con léxico de telecom — ventana de 365 días, todo el país.**

| | fuerte o débil | solo fuerte |
|---|---|---|
| procesos con algún código `4322xx` | 385 | 385 |
| …con ese léxico | 64 (16,6 %) | 26 (6,8 %) |
| **(a)** además con código 72/81 (en cualquier posición) | 4 de 64 | 1 de 26 |
| (a1) el radar **hoy lo persiste** | 0 de 4 | 0 de 1 |
| (a2) el radar **hoy lo descarta** (72/81 solo en secundarios) | 4 de 4 | 1 de 1 |
| **(b)** solo familia 43, sin 72/81 en ningún código | 60 de 64 | 25 de 26 |

Términos en los 385: `ANTENA` 13 · `TORRE` 8 · `TELECOMUNICACION` 7 ·
`LINEA DE VIDA` 2 · `RED` 18 · `MONITOREO` 24 (un proceso puede llevar varios).

* **Hallazgo:** «(a) ya capturado» **no existe en la práctica**: 0 de 4. Lo que
  la instrucción llamaba (a) es en realidad otra forma de escape, la que le
  pasó a FONDIGER (72/81 solo en secundarios). Se separó como (a2).
* Los cuatro de (a): FONDIGER, un monitoreo satelital de vehículos
  (`CO1.REQ.11364601`, UAESP, $6,5 M) y dos fuera de territorio.
* **Histórico completo** (sin límite de fecha, 2.775 procesos con `4322xx`):
  395 con léxico (fuerte o débil), 170 solo fuerte. (a1) = 0 de 4;
  (b) = 391 de 395.

**(2) De los (b): territorio NEG y sobre el piso de $20M — el escape accionable.**

| ventana, 365 días | fuerte o débil | solo fuerte |
|---|---|---|
| (b) | 60 | 25 |
| (b) en territorio NEG | 37 (61,7 %) | 16 (64,0 %) |
| …sobre el piso (≥ $20 M) | **30** | **15** |
| …bajo el piso / sin valor | 7 / 0 | 1 / 0 |
| …≥ $20 M y ≤ $600 M (ventana del perfil de SECOP) | 27 | 12 |
| …> $600 M | 3 | 3 |
| referencias distintas (entidad + número) de las sobre el piso | 24 | 11 |

* **No da cero.** Hay escape real: **15 ids (11 referencias) con léxico fuerte**,
  o 30 ids (24 referencias) si se cuenta el léxico débil.
* Sumando (a2) en territorio y sobre el piso (1 id: FONDIGER): **16 ids con
  léxico fuerte, 31 con débil**.
* El conteo con léxico débil trae ruido visible: monitoreo de vehículos,
  switches de TI, cableado estructurado de una alcaldía. El conteo fuerte es el
  que se parece a «torres».
* Los 15 con léxico fuerte, en territorio y ≥ $20 M, son: **torres** — la
  adquisición e instalación de torres de comunicaciones (`0200-ARC-CBNL06-2026`,
  Bogotá, $853 M, tres ids) y una torre autosoportada de 60 m (Bogotá,
  $595,6 M); **mantenimiento de mástiles y antenas** (Bogotá, $600 M, dos ids);
  **FONDIGER** (primera fase); y **suministro de antenas** (Starlink del
  ejército, municipios de Antioquia, policía). Es mezcla de obra de torre y
  compra de equipo; esto último es lo que NEG probablemente no hace.
* **Histórico:** 223 ids (b) en territorio y ≥ $20 M con léxico fuerte o débil;
  98 solo con fuerte.
* Fuera de territorio (≥ $20 M, léxico fuerte o débil): 20 ids en la ventana,
  sobre todo Caldas, Meta y Valle. No son escape «de NEG» hoy, y son la base de
  la pregunta de qué departamentos abrir.

**(3) ¿El léxico v1.1 pesca telecom? — Respuesta: NO. Sí hay fuga.**

Hay dos razones, y cada una basta por sí sola.

1. **El léxico v1.1 no contiene ningún término de telecom.** Los 43 términos son
   de obra civil y mantenimiento (`ADECUACIONES`, `CUBIERTA`, `INFRAESTRUCTURA`,
   `MANTENIMIENTO…`). No están `TORRE`, `TELECOMUNICACION`, `ANTENA`,
   `LINEA DE VIDA` ni `MONITOREO`. (Se buscó con límites de palabra; sin ellos,
   `ACTIVIDADES` contiene `VIDA` y da un falso positivo.)
2. **Aunque los tuviera, el código manda y el texto no rescata.** En
   `clasificarProceso` el texto solo decide cuando el proceso **no tiene código**.
   Con código fuera de familia el veredicto es `no`, y el texto solo deja una
   marca (`descartado_con_texto_coincidente`). De los 385 procesos con `4322xx`
   en la ventana, **ninguno** llega sin código principal (0), así que el texto
   nunca habla. Señal de los 385: `codigo_fuera_de_familia` 245 ·
   `fuera_de_territorio` 136 · `codigo_en_familia` 4.
   Ese «hay texto» se cumple en 74 de los 385 (19,2 %), por términos genéricos
   (`INFRAESTRUCTURA` 16, `ADECUACION` 3…), y **aun así no entran**.

Conclusión: **agregar términos de telecom al léxico no cierra este hueco.** Lo
cerraría tocar el criterio de familia (§9.2) o leer los códigos secundarios
(§9.3). Eso es decisión de negocio y exige cambiar `secopMapeo.ts`.

Aparte, la búsqueda por **texto** (sin mirar el código) con el mismo léxico
fuerte, en la ventana, 4 modalidades, todo el país, da 398 procesos; 185 en
territorio, de los cuales el radar persiste 71 (38,4 %), todos por tener
principal 72/81 (señal `codigo_en_familia`). **114 en territorio no entran; 104
de ellos ≥ $20 M.** Esa lista es ruidosa (`TORRE` también es «torre de control»
de aeropuerto, «torre de andamio», «torre 1 de un hospital», «servidor tipo
torre»), pero contiene trabajo de torres clasificado **fuera de 43**
(p. ej. «implementación de torre autosoportada de 35 m» con principal `73181900`
y `24101700`; «mantenimiento de las estructuras metálicas de la TWR»,
`24101700`). **La fuga de telecom no es solo de la familia 43.**

**(4) Subcódigos de la familia 43 — señal contra ruido.**

Ventana, 365 días, territorio NEG, decidiendo por el **código principal** (que
es como decide el radar):

| si se abriera… | procesos | ≥ $20 M | con léxico fuerte (≥ $20 M) |
|---|---|---|---|
| **toda la familia 43** | 1.663 | 1.205 | 28 (27) |
| clase `4322` entera | 209 | 183 | 16 |
| solo `43221700` | 22 | 19 | 5 |
| solo `43222600` | 27 | 22 | 1 |
| solo `43222903` | 4 | 4 | 4 |
| solo `43222900` (el de la instrucción) | **0** | 0 | 0 |

* **Abrir la familia 43 entera mete 1.205 procesos ≥ $20 M al año al radar para
  rescatar 27 con léxico de torres: 2,2 % de señal, 97,8 % de ruido.** Para
  dimensionar: la 09 contó 6.212 persistidos con código en la ventana
  (cifra de §0, **no recalculada aquí**).
* El ruido es IT puro: la clase con más procesos con algún código 43 es
  `432115` Computadores (869), seguida de software de seguridad (348),
  impresoras (287) y software de empresa (267). Los códigos de telefonía y red
  suman una fracción pequeña.
* **`43222900` nunca aparece como código principal.** Solo se ve como secundario
  (como en FONDIGER). Añadirlo a `FAMILIAS_RUP_NEG` no capturaría nada hoy.
  > ⚠ **CORREGIDO el 7-dic-2026 (instrucción 14): esta afirmación es falsa como
  > está escrita.** `43222900` **sí** aparece como principal —1 proceso en la
  > ventana (país, 4 modalidades), 12 en el histórico, 51 filas en todo el
  > dataset—. Lo cierto es el acotado: en **territorio**, ventana y 4
  > modalidades da **0**, y por eso la conclusión («no capturaría nada hoy») se
  > sostiene. La cifra vieja no se borra; ver §9.7.
* **`43222903` «Accesorios de equipo de telefonía» es el único código donde la
  señal es limpia:** 6 de 6 procesos con ese principal (todo el país) son
  torres de comunicaciones. En territorio: 4 ids, ≥ $20 M, **2 referencias**
  (el volumen es bajo). Es candidato **a nivel de código** por precisión, no por
  volumen.
  > ⚠ **CORREGIDO el 7-dic-2026 (instrucción 14): «6 de 6 son torres de
  > comunicaciones» no se sostiene.** Son 6 de 6 con la palabra «torre», pero 2
  > ids (1 referencia, SENA Guainía, fuera de territorio) son una **torre de
  > alturas** de entrenamiento. Torres de comunicaciones: **4 de 6** en el país.
  > Lo que sí se confirmó es **4 de 4 en territorio**, que es lo que sostiene la
  > recomendación. Ver §9.7 y §9.8.
* `43221700` «Equipo fijo de red y componentes» (22 en territorio, 5 con léxico
  fuerte) y `43222600` «Equipo de servicio de red» (27; 1) son mixtos: traen
  antenas junto con enrutadores y switches. Tienen ruido alto.

Subcódigos 43 exactos que acompañan a un proceso con léxico fuerte (ventana,
todo el país; 42 procesos): `43221700` 8 · `43222903` 6 · `43222600` 4 ·
`43211500` Computadores 3 (ruido: «torre» de servidor) · `43221712` 2 ·
`43221706` 2 · `43223340` 2 · y uno cada uno `43221709`, `43223300`,
`43222606`, `43222900`.

Tabla completa de la clase `4322` como principal, en territorio (procesos ·
≥ $20 M · con léxico fuerte): `43222600` 27·22·3 · `43221700` 22·19·7 ·
`43222500` 25·25·0 · `43223300` 18·18·1 · `43222501` 10·7·0 · `43221706`
8·8·2 · `43221722` 9·5·0 · `43222609` 6·6·0 · `43221500` 9·8·0 · `43221701`
10·7·0 · `43222903` 4·4·6¹ · `43223340` 2·2·2. (¹ el 6 cuenta todo el país.)

**Pregunta para Giovanny, con los números al lado:** `43222903` y, con cautela,
`43221706`/`43221712` (antenas/accesorios) rescatan torres con poco ruido;
`43221700`, `43222600` y la clase entera rescatan más torres pero con
relación señal/ruido de 1 a 5 hasta 1 a 20.

**(5) `72141100` en contexto telecom.**

* Ventana: 548 procesos con `72141100` (511 como principal, 37 solo como
  secundario), 258 en territorio. **Solo 2 de los 548 tienen léxico fuerte de
  telecom (0,4 %)**; en territorio, **1 (FONDIGER)**. Histórico: 7 de 2.193.
* Añadir `72141100` **a nivel de código** metería 253 procesos al año en
  territorio y ≥ $20 M, **243 de ellos hoy descartados**, de los cuales 1 es
  de telecom. Ruido: 242 a 1.
* Lo que trae es obra vial y espacio público (los primeros que se ven:
  «mejoramiento de la vía que comunica el casco urbano con la vereda…»,
  andenes, alcantarillado, recreo cultural). El `72141100` es la clase de
  pavimentación; en este dato casi no es cimentación de torre.
* La clase `7214` entera en territorio: 1.236 procesos en la ventana, 1.183
  descartados y ≥ $20 M, 9 con léxico fuerte. Más ruido todavía.
* **Lectura de la medición, no decisión:** `72141100` a nivel de código **no
  compra señal de telecom**; arrastra el mismo problema de obra vial que la 09
  dejó pendiente. El caso FONDIGER se resuelve mejor por §9.3 que por abrir
  `72141100`. Que la cimentación de una torre «sea» construcción de
  infraestructura es verdad de ingeniería; que el código `72141100` la
  capture **no** lo muestra el dato.

### 9.2 Qué cambia en la recomendación del documento

* **§0 y §6 asumían que cubrir la familia 72 y 81 bastaba para telecom. No es
  cierto:** hay 15 ids (11 referencias) de torres/antenas con principal en
  familia 43, en territorio y ≥ $20 M, que ni el radar ni la lista de 15 de
  SECOP ven. Hasta que NEG decida si las quiere, son escape.
* **Dato nuevo para §6 (SECOP y radar iguales):** el radar decide por el
  principal. Si el feed de SECOP empareja por cualquiera de los códigos
  (principal o adicionales), **ya no son iguales** aunque las listas lo sean.
  No está medido.

### 9.3 Si el radar mirara también los códigos secundarios

Se midió, solo como dato. En territorio, ventana, 4 modalidades: **368 procesos
llevan `7210`, `7215` u `8110` en un código secundario.** El radar ya persiste
207 (56,3 %) por el principal. **161 no entran; 136 son ≥ $20 M; 32 coinciden
con el léxico de NEG; 2 con léxico fuerte de telecom; 9 llevan `4322xx`.** Los
161 descartados tienen principal en familias tan distintas como `4619`, `8010`,
`7214`, `3912`, `4010`, `3911`: muchos serían ruido. Cambiar a «cualquier
código» es un cambio de criterio del radar (código del panel, build y
despliegue de `radar`), **no es parte de este documento**.

*Esta medición se amplió el 7-dic-2026 (instrucción 14): contra el catálogo completo que el radar acepta, con el desglose de legítimo y ruido y la respuesta a IDIGER, en la §9.6.*

### 9.4 Lo que NO se pudo medir, y lo dudoso

* **Cómo empareja el feed de SECOP II** (principal, adicionales, clase,
  exacto). No está en datos abiertos. Sin eso, «ya capturado por SECOP» no se
  puede afirmar ni negar para FONDIGER.
* **Cuántas de las 15 referencias son trabajo de NEG.** Mezclan obra de torre y
  compra de equipo. La clasificación es por el texto, no por haber leído cada
  pliego.
* **El léxico de telecom es de la medición**, no validado. `TORRE` pesca
  andamios, torres de control y torres de edificios; por eso se separó
  fuerte de débil y se muestran ejemplos.
* **«Territorio» incluye el 4-dic-2026.** Antioquia y Boyacá entraron esa
  fecha; el histórico mezcla periodos con otro territorio.
* **Modalidades:** solo las 4 de la ingesta. Licitación pública, que el radar
  no ingiere, no se midió para telecom.
* Los nombres de clase y familia UNSPSC salen del dataset `f789-7hwg` de
  datos.gov.co (no del selector de SECOP II); los de producto, de `6jra-9p2v`.
  La clase `721411` no tiene nombre de producto allí; el nombre es de clase.
* Sobre «estar en los 15 de SECOP»: ninguno de los códigos `43xx` está entre
  ellos, bajo cualquiera de los dos supuestos (exacto o por clase).

* **(Instrucción 14) «Legítimo» no se midió: se aproximó.** No se leyó ningún
  pliego. El 22 % de §9.6 es un piso mecánico (el texto coincide con el léxico
  de NEG o con telecom fuerte); la lectura a ojo de una muestra sugiere que es
  bajo. Ver la definición y su límite en §9.6.
* **(Instrucción 14) «Torre real» por subcódigo es léxico, no lectura.** La
  columna «estricto» de §9.7 (telecomunicaciones, antena, o torre con una
  palabra de contexto de telecom) es una regla de la medición. Dos casos se
  leyeron a mano y el léxico se equivocó en ambos sentidos: ver §9.7.
* **(Instrucción 14) Un secundario del catálogo no demuestra que el proceso sea
  de NEG.** Solo demuestra que una de las clases que el radar acepta aparece
  en la lista de códigos. Si el feed de SECOP II empareja o no por secundarios
  sigue sin poderse medir (§9.0).
* **(Instrucción 14) Lo que cuesta construirlo** (código del radar, pruebas,
  despliegue de `radar`, y el efecto sobre las alertas ya emitidas) **no se
  midió**: aquí solo está el volumen que entraría.
* **(Instrucción 14) Las cifras de «histórico»** mezclan periodos con otro
  territorio y con otras modalidades de ingesta; sirven para ver si una señal
  de la ventana es estable, no para dimensionar.

### 9.5 Cómo se recalcula

```
npx vitest run --config vitest.telecom-43.config.ts
```

Desde la raíz de `sst-panel-web`. Corre
`scripts/sigp/telecom-familia43.pozo.ts` (no entra a `npm test`: se llama
`*.pozo.ts` y tiene su propia config). Usa `ingerirSecop()` con el léxico
vigente: no reimplementa el criterio. Tarda de 2 a 5 minutos y sale a la red.
Imprime controles, el caso FONDIGER, y cada cifra con su denominador; la prueba
**falla** si alguna cosecha queda truncada.

La instrucción 14 añadió una segunda prueba al mismo archivo, `instrucción 14 —
secundarios y subcódigos 4322xx` (§9.6 a §9.8). El **comando es el mismo**; para
correr solo la nueva:

```
npx vitest run --config vitest.telecom-43.config.ts -t "instrucción 14"
```

Tarda unos 2 minutos. Cosecha tres veces el territorio y el país (base de
43.905 procesos, secundarios del catálogo, código 43 de la ventana, histórico
`4322xx`), compara cada cosecha con `count(*)` y además **falla** si el conteo
de «extras» en territorio sale distinto desde la base completa que desde la
cosecha por secundarios (control cruzado). El catálogo se importa de
`secopMapeo.ts` (`FAMILIAS_RUP_NEG`, `CLASES_CON_ADJUDICACION_NEG`) y el
veredicto hipotético sale de `clasificarProceso()`: no se reimplementa.


### 9.6 El costo de leer los códigos secundarios, medido

*Instrucción 14, medido el 7-dic-2026. Misma ventana (365 días desde el
7-dic-2025), 4 modalidades, léxico v1.1. Territorio = Bogotá, Cundinamarca,
Boyacá y Antioquia. Unidad: id del proceso.*

**Qué se simuló.** Para cada proceso cuyo principal NO entra hoy, se miró si
alguno de sus códigos **secundarios** cae en lo que el radar ya acepta
(`FAMILIAS_RUP_NEG`: `7210`, `7215`, `8110`; `CLASES_CON_ADJUDICACION_NEG`:
`301717`, `311628`, `831018`) y se le pasó ese código al `clasificarProceso()`
real, con su territorio. «Extra» = hoy no entra y entraría. Un proceso sin
principal y con texto que coincide ya entra hoy y no cuenta como extra.
Control: el conteo de extras en territorio da **174** tanto desde la base
completa (43.905 procesos) como desde la cosecha por secundarios.

| | país | territorio NEG |
|---|---|---|
| procesos con algún secundario del catálogo | 886 | 385 |
| …de ellos el radar ya persiste por el principal | n/m | 211 (54,8 %) |
| **procesos extra al año** | **371** | **174** |
| …sobre el piso de $20 M | 318 | **147** |
| …bajo el piso / sin valor | 52 / 1 | 26 / 1 |
| …≥ $20 M y ≤ $600 M · > $600 M | 276 · 42 | 117 · 30 |
| referencias distintas (entidad + número) | 347 | 160 |
| aumento sobre lo que el radar persiste hoy en territorio (6.238) | n/m | +2,8 % |

*n/m = no medido para el país.* Los 174 entran con señal `codigo_en_familia`
160, `codigo_en_clase_sin_texto` 10 y `codigo_en_clase_con_texto` 4. Por el
secundario que los trae: `721015` 53, `721515` 17, `811015` 13, `311628` 11,
`721029` 10, `721516` 9; el resto, de a pocos. Por familia del **principal**
(lo que el radar hoy ve y descarta): `4619` 15, `8010` 10, `3912` 7, `7214` 7,
`3911` 7, `4010` 6, `7212` 5, `2711` 5. El aumento es de unos 0,5 procesos por
día, en su mayoría con un principal de otra familia (la clase válida solo
aparece en la lista de secundarios).

**Cómo se define «legítimo» (es un juicio, no un dato).** Un extra es
**legítimo** si el texto de su objeto coincide con el léxico de NEG sin veto
(`descartado_con_texto_coincidente`) o con el léxico fuerte de telecom de esta
medición. Es un criterio **mecánico y conservador**: no leyó pliegos y deja
fuera todo lo que NEG podría querer pero que el léxico no nombra. **Ruido** =
ni lo uno ni lo otro. No significa «no es de NEG».

| | extra | legítimo | ruido |
|---|---|---|---|
| territorio, todos | 174 | 37 (21,3 %) | 137 (78,7 %) |
| territorio, ≥ $20 M | 147 | 33 (22,4 %) | 114 (77,6 %) |
| país, todos | 371 | 83 (22,4 %) | 288 (77,6 %) |

De los 37 legítimos en territorio, 35 lo son por el léxico de NEG y 2 por telecom
fuerte. **De esos 2, uno es FONDIGER y el otro es un falso positivo del léxico**
(«ascensores de la Torre B» de un edificio). Es decir: **leer secundarios trae
exactamente 1 proceso de telecom de verdad al año en territorio**, y es el
caso que motivó la medición. Con algún código `4322xx` hay 10 de los 174; los
otros 9 no se leyeron uno a uno (uno de los que se ven es de puntos de red).

**Una lectura a ojo, que es una muestra y no un dato.** Se leyeron las 38
primeras filas «ruido» (territorio, ≥ $20 M, orden por id). Unas 10 parecen
trabajo que NEG podría hacer aunque el léxico no lo nombre: red eléctrica de
media tensión, alcantarillado y plantas de tratamiento, pozos, puntos de
anclaje para trabajo en alturas, vivienda, pavimento. El resto es
mantenimiento de aire acondicionado y extintores, gases medicinales,
mobiliario, logística y papelería. Con esa lectura el «legítimo» estaría
entre **~22 % (piso mecánico) y ~40 %**, con n = 38 y sin leer ningún pliego:
**no usarlo como cifra, solo como orden de magnitud.**

**IDIGER `FONDIGER-SA-MC-003-2026`, las dos fases.** Consultados los dos ids:

| id | principal | secundarios | hoy | leyendo secundarios |
|---|---|---|---|---|
| `CO1.REQ.11216558` (23-oct) | `43222600` | ninguno | no | **NO** |
| `CO1.REQ.11452254` (1-dic) | `72141100` | `43221700`, `43222600`, `43222900`, `72103300` | no | **SÍ** (`codigo_en_familia`, por `72103300`, familia `7210`) |

* **Fase 2: sí**, y solo porque `72103300` está entre los secundarios.
* **Fase 1: no.** No tiene secundarios; su único código es `43222600`, que no
  está en el catálogo. **Leer secundarios no la recupera por ninguna vía.**
  Para ver la fase 1 haría falta añadir `43222600` como código del radar, que
  tiene 61 procesos al año con 4 de torre real (6,6 %), ver §9.7.
* Los dos son Bogotá, selección abreviada de menor cuantía, $472.816.570.
  Con la lectura de secundarios el radar vería el proceso al publicarse la
  fase 2, el 1-dic-2026; la fase 1 (23-oct) queda perdida.

**Contradicciones con lo escrito antes** (no se borran las cifras viejas; se
marcan aquí):

* §9.3 daba 161 procesos no persistidos hoy (solo `7210`, `7215`, `8110`).
  Con el catálogo completo (tres familias **y** tres clases) son **174** en
  territorio; 14 de ellos entran por una de las tres clases (por el primer
  secundario reconocido). 161 + 14 no cuadra exacto con 174 y **no se auditó
  la diferencia** (otra fecha de corte, y las clases pueden compartir proceso).
* §9.3 dice «32 coinciden con el léxico de NEG» y «2 con léxico fuerte de
  telecom» (sobre 161). Aquí son 35 y 2 (sobre 174); de esos 2, uno es el
  falso positivo de «Torre B». Si el «2» de §9.3 era el mismo caso, entonces
  telecom real era 1 también allí: **no se verificó**.

### 9.7 Subcódigo por subcódigo de la clase 4322

*Procesos con algún `4322xx` en la ventana: 385 (país, 4 modalidades), de los
que 26 tienen léxico fuerte de telecom: **reproduce §9.1 (385 y 26)**. Hay 72
subcódigos distintos; un proceso puede llevar varios, así que las filas no
suman 385.*

**Definiciones.** «Procesos/año» = con ese código en **cualquier** posición,
país, ventana. «De torre real» = léxico «estricto» (telecomunicaciones, antena,
o torre acompañada de una palabra de contexto de telecom: autosoportada,
venteada, celosía, radio, celular, comunicaciones, fibra…). Es **una regla
léxica, no lectura de pliegos**. «% señal» = estricto ÷ procesos/año.
«Histórico» = desde siempre, 4 modalidades, país. «Principal» = el código es
el principal del proceso. «Recupera» = si **solo ese código** se añadiera
(a nivel de código, mirando solo el principal) cuántos procesos de territorio,
≥ $20 M y no persistidos hoy entrarían, y cuántos de ellos de torre real.

| código | nombre | procesos/año | territorio | torre real | % señal (año) | torre real / histórico | ¿principal? año (país/terr.) · histórico | recupera (principal) |
|---|---|---|---|---|---|---|---|---|
| `43222600` | Equipo de servicio de red | 61 | 41 | 4 | 6,6 % | 14 de 429 (3,3 %) | sí · 45/27 · 411 | 22 (1 de torre) |
| `43221700` | Equipo fijo de red y componentes | 46 | 31 | 8 | 17,4 % | 26 de 267 (9,7 %) | sí · 36/22 · 257 | 19 (4) |
| `43223300` | Dispositivos de conectividad / Datacom | 34 | 25 | 1 | 2,9 % | 5 de 173 (2,9 %) | sí · 26/18 · 165 | 18 (1) |
| `43222500` | Equipo de seguridad de red | 33 | 29 | 0 | 0 % | 1 de 221 | sí · 29/25 · 217 | 25 (0) |
| `43221722` | Equipo fijo de red y componentes | 17 | 11 | 0 | 0 % | 1 de 66 | sí · 12/9 · 61 | 5 (0) |
| `43222501` | Equipo de seguridad de red | 17 | 10 | 0 | 0 % | 0 de 156 | sí · 15/10 · 154 | 7 (0) |
| `43221706` | Equipo fijo de red y componentes | 14 | 9 | 2 | 14,3 % | 10 de 66 (15,2 %) | sí · 13/8 · 65 | 8 (2) |
| `43222609` | Equipo de servicio de red | 13 | 7 | 0 | 0 % | 3 de 63 | sí · 11/6 · 61 | 6 (0) |
| `43221500` | Gestión de llamadas | 12 | 10 | 0 | 0 % | 1 de 73 | sí · 11/9 · 72 | 8 (0) |
| `43221701` | Equipo fijo de red y componentes | 10 | 10 | 0 | 0 % | 0 de 32 | sí · 10/10 · 32 | 7 (0) |
| `43222606` | Equipo de servicio de red | 9 | 1 | 1 | 11,1 % | 1 de 31 | sí · 9/1 · 31 | 1 (0) |
| `43222800` | Equipo de telefonía | 9 | 7 | 0 | 0 % | 1 de 73 | sí · 7/5 · 71 | 4 (0) |
| `43222612` | Equipo de servicio de red | 11 | 4 | 0 | 0 % | 0 de 45 | sí · 5/1 · 38 | 1 (0) |
| `43223303` | Dispositivos de conectividad / Datacom | 8 | 4 | 0 | 0 % | 0 de 44 | sí · 7/4 · 43 | 4 (0) |
| `43221721` | Equipo fijo de red y componentes | 8 | 3 | 0 | 0 % | 3 de 75 | sí · 7/2 · 73 | 2 (0) |
| `43221800` | Dispositivos de red óptica | 7 | 5 | 0 | 0 % | 2 de 35 | sí · 3/2 · 31 | 2 (0) |
| **`43222903`** | **Accesorios de equipo de telefonía** | **6** | **4** | **4** | **66,7 %** (fuerte: 6 de 6) | **29 de 37 (78,4 %)** | **sí · 6/4 · 37** | **4 (4)** |
| `43223100` | Infraestructura de redes móviles y digitales | 5 | 3 | 0 | 0 % | 1 de 51 | sí · 4/2 · 50 | 2 (0) |
| `43221712` | Equipo fijo de red y componentes | 5 | 3 | 2 | 40,0 % | 7 de 19 (36,8 %) | sí · 5/3 · 19 | 3 (0) |
| `43222817` | Equipo de telefonía | 4 | 1 | 0 | 0 % | 7 de 21 (33,3 %) | sí · 4/1 · 20 | 0 (0) |
| `43222900` | Accesorios de equipo de telefonía | 3 | 2 | 1 | 33,3 % | 5 de 14 (35,7 %) | **sí** · 1/**0** · 12 | 0 (0) |
| `43221709` | Equipo fijo de red y componentes | 2 | 1 | 1 | 50,0 % | 2 de 7 (28,6 %) | sí · 1/1 · 6 | 1 (1) |
| `43223340` | Dispositivos de conectividad / Datacom | 2 | 2 | 2 | 100 % | 2 de 8 (25,0 %) | sí · 2/2 · 8 | 2 (2) |
| `43221729` | Equipo fijo de red y componentes | 1 | 0 | 0 | 0 % | 5 de 10 (50,0 %) | sí · 0/0 · 9 | 0 (0) |
| otros 48 subcódigos | (varias clases) | 83 en total | 52 | 0 | 0 % | 26 de 546 (4,8 %) | sí · 65 · 528 (suma) | n/m por código |

*(Los 48 restantes no se desglosan aquí: tienen 4 procesos o menos y ninguno
de torre real en la ventana; el desglose uno por uno de los 72 sale en la
medición. 65 de los 72 subcódigos aparecen como principal en la ventana y 71
en el histórico: **casi todos los `4322xx` se usan como código principal**, así
que añadir cualquiera de ellos sí cambia qué entra.)*

**Lo que el desglose dice, por código.**

* **`43222903`** es el único con señal alta **y** volumen en el histórico. Ver §9.8
  para la corrección de la cifra «6 de 6».
* **`43222900`: NO es cierto que «nunca aparece como principal».** Aparece:
  1 proceso en la ventana (país, 4 modalidades; 10 con todas las modalidades),
  12 en el histórico (país, 4 modalidades) y 51 filas en todo el dataset; en la ventana los
  últimos son cableado/fibra, tablets y convenios de ligas deportivas. **Lo
  que sí es cierto:** en territorio, ventana y 4 modalidades da **0**. Por eso
  añadirlo no recupera nada hoy, pero no porque sea siempre secundario.
* **`43222600`** (el principal de la fase 1 de FONDIGER) es el subcódigo más
  grande de la clase: 61 procesos al año con 4 de torre real (6,6 %); de los 22
  que recuperaría en territorio ≥ $20 M, **1** es de torre (el propio
  FONDIGER).
* **`43221700`** y **`43221706`** traen antenas (satelital, direccionales) pero
  mezcladas con routers y switches: 17,4 % y 14,3 % en la ventana, 9,7 % y
  15,2 % en el histórico.
* **`43223340`, `43221709`, `43221712`, `43222900`** tienen 50–100 % o 33–40 %
  en la ventana, pero con 2 a 5 procesos al año; en el histórico caen a
  25–37 %. No es señal estable: es n pequeño.

**Dos casos leídos a mano, donde el léxico se equivocó.**

* `43223340` = «laboratorio de transmisión digital, herramienta de
  telecomunicaciones» (Boyacá, $146 M, **un mismo objeto en dos ids**,
  dotación de laboratorio educativo). El léxico dice 100 % torre real; **no es
  torre ni obra de NEG**.
* `43222903` en Guainía (SENA, 2 ids de 1 referencia): «traslado, adecuación y
  puesta en funcionamiento de la **torre de alturas** del centro ambiental»: es
  una torre de entrenamiento de trabajo en alturas, no de comunicaciones. El
  léxico estricto la deja fuera (correcto); el léxico fuerte la cuenta.

### 9.8 El menú que queda

*No decide el alcance: pone el número al lado. La decisión es de Giovanny.*

**Ratificar `43222903` como «añadir», con una corrección.**

| medida | cifra |
|---|---|
| ventana, país | 6 procesos (3 referencias); léxico fuerte 6 de 6 |
| ventana, territorio NEG | 4 ids (2 referencias), 4 de 4 de torre real, 4 de 4 ≥ $20 M, ninguno persistido hoy |
| histórico, país | 37 procesos, 29 de torre real (78,4 %); 31 en territorio, 26 de torre real |
| aparece como principal | sí: 37 de 37 en el histórico (nunca solo como secundario) |

* **Confirmado: 4 de 4 en territorio en la ventana.**
* **Corregido: «6 de 6 son torres de comunicaciones» no se sostiene.** Son 6
  de 6 con léxico «torre», pero **2 ids (1 referencia, SENA Guainía, fuera de
  territorio) son una torre de alturas**, no de telecom. Torres de
  comunicaciones: 4 de 6 en el país (66,7 %) y 29 de 37 en el histórico (78,4
  %). Sigue siendo la mayor señal de toda la clase.
* Volumen: 4 procesos al año en territorio (**2 referencias**). Se añade por
  precisión, no por volumen.

**Candidatos nuevos con señal ≥ 50 %: ninguno que aguante.** Con el criterio
«≥ 50 % de torre real en la ventana» pasan tres códigos, pero ninguno es
robusto:

| código | ventana | histórico | por qué se marca como dudoso |
|---|---|---|---|
| `43223340` | 2 de 2 (100 %) | 2 de 8 (25 %) | los 2 son el mismo objeto de dotación de laboratorio: falso positivo del léxico, ver §9.7 |
| `43221709` | 1 de 2 (50 %) | 2 de 7 (28,6 %) | n = 2; un proceso de mástiles y antenas de aeropuerto ($600 M) y otro de material didáctico |
| `43222903` | 4 de 6 (66,7 %) | 29 de 37 (78,4 %) | **este sí aguanta** |
| `43221729` | 0 de 1 | 5 de 10 (50 %) | solo en el histórico, 0 torres reales en la ventana: no recupera nada hoy |

También por encima de 50 % en el histórico y con n muy pequeño: `43221703`
(3 de 6), sin torre real en la ventana. **Se marcan, no se recomiendan.**

**Descartados con su cifra** (señal de torre real en la ventana · en el
histórico): `43222600` 6,6 % · 3,3 %; `43221700` 17,4 % · 9,7 %; `43221706`
14,3 % · 15,2 %; `43223300` 2,9 % · 2,9 %; `43221712` 40 % (n = 5) · 36,8 %;
`43222900` 33,3 % (n = 3) · 35,7 %; `43222817` 0 % · 33,3 %; el resto de la
clase, 0 % a 15 %. **Ninguno pasa de 50 % con un volumen que lo justifique.**

**Lo que cuesta cada vía, medido.**

| vía | extra al año (territorio) | ≥ $20 M | de telecom real |
|---|---|---|---|
| leer secundarios del catálogo (§9.6) | 174 | 147 | 1 (FONDIGER fase 2) |
| añadir `43222903` (a nivel de código) | 4 | 4 | 4 |
| añadir `43222600` | 22 | 22 | 1 |
| añadir `43221700` | 19 | 19 | 4 |
| clase `4322` entera, por principal (cifra de §9.1, no recalculada) | 209 | 183 | 16 con léxico fuerte (no «estricto») |

La relación señal/ruido de cada fila es la que está al lado: la decisión de
cuál asumir es de Giovanny. Lo que esta medición **no** dice es cuántas de las
torres de `43222903` y de los `43221700` son compras que NEG podría suministrar
(equipo) y cuántas obra: eso exige leer los pliegos.

---

## Anexo — clases que el radar acepta por código y su presencia en SECOP

Persistidos por el radar en la ventana, con código. "Con texto" = además
coinciden con el léxico. "En SECOP" = clase presente en los 15 códigos.

| clase | persistidos | con texto | en SECOP | nombre |
|---|---|---|---|---|
| 721015 | 2.012 | 966 | sí | Servicios de apoyo para la construcción |
| 811015 | 693 | 255 | **no** | Ingeniería civil |
| 721033 | 532 | 211 | sí | Servicios de mantenimiento y reparación de infraestructura |
| 721029 | 511 | 292 | sí | Servicios de mantenimiento y reparación de instalaciones |
| 721021 | 348 | 27 | **no** | Control de plagas |
| 721540 | 295 | 30 | **no** | Servicios de edificios especializados y comercios |
| 721515 | 266 | 74 | sí | Servicios de sistemas eléctricos |
| 811017 | 195 | 13 | **no** | Ingeniería eléctrica y electrónica |
| 311628 | 137 | 56 | **no** | Ferretería en general |
| 721518 | 115 | 3 | **no** | Servicios de mantenimiento y reparación de instalación de máquinas |
| 721516 | 88 | 10 | **no** | Servicios de sistemas especializados de comunicación |
| 721527 | 83 | 26 | sí | Servicios de instalación y reparación de concreto |
| 721545 | 76 | 6 | **no** | Servicios de mantenimiento e instalación de equipo pesado |
| 721512 | 59 | 18 | **no** | Servicios de construcción y mantenimiento de HVAC |
| 811016 | 57 | 9 | **no** | Ingeniería mecánica |
| 721536 | 56 | 11 | **no** | Servicios de terminado interior, dotación y remodelación |
| 721519 | 53 | 20 | sí | Servicios de albañilería y mampostería |
| 721539 | 53 | 21 | sí | Servicio de preparación de obras de construcción |
| 721541 | 50 | 5 | **no** | Mantenimiento y reparación de equipo de sistemas de distribución |
| 721543 | 46 | 7 | **no** | Mantenimiento y reparación de equipo de generación de energía eléctrica |
| 721511 | 40 | 19 | **no** | Servicios de construcción de plomería |
| 721531 | 34 | 20 | **no** | Servicios de construcción de facilidades atléticas y recreativas |
| 811022 | 31 | 11 | **no** | Ingeniería de transporte |
| 831018 | 29 | 3 | **no** | Servicios eléctricos |
| 721529 | 26 | 6 | **no** | Servicios de montaje de acero estructural |
| 721517 | 26 | 3 | **no** | Servicios de instalación de sistemas de seguridad física e industrial |
| 721526 | 25 | 18 | sí | Servicios de techado y paredes externas y láminas de metal |
| 721542 | 24 | 1 | **no** | Mantenimiento y reparación de instalación de instrumentación |
| 721510 | 23 | 1 | **no** | Servicios de construcción y mantenimiento de calderas y hornos |
| 721532 | 22 | 17 | sí | Servicios de recubrimiento, impermeabilización protección contra clima y fuego |
| 721513 | 20 | 16 | **no** | Servicios de pintura e instalación de papel de colgadura |
| 721524 | 20 | 8 | sí | Servicios de montaje e instalación de ventanas y puertas |
| 721525 | 20 | 20 | sí | Servicios de instalación de pisos |
| 811026 | 17 | 3 | **no** | Servicios de muestreo |
| 721520 | 15 | 12 | sí | Servicios de pañetado y drywall |
| 721544 | 14 | 8 | **no** | Mantenimiento y fabricación de accesorios para tuberías |
| 721523 | 13 | 7 | sí | Servicios de carpintería |
| 721530 | 13 | 4 | **no** | Servicios de vidrios y ventanería |
| 811027 | 12 | 3 | **no** | Diseño e ingeniería de sistemas instrumentados de control |
| 721514 | 9 | 6 | sí | Servicios de construcción de recubrimientos de muros |
| 721535 | 8 | 3 | **no** | Servicios de limpieza estructural externa |
| 811024 | 6 | 1 | **no** | Ingeniería de transmisión de energía eléctrica |
| 721522 | 5 | 3 | sí | Servicios de baldosas Terrazo y mármol y mosaicos |
| 811021 | 5 | 5 | **no** | Ingeniería de océanos |
| 811025 | 4 | 1 | **no** | Servicios de permisos |
| 721534 | 4 | 0 | **no** | Servicios de aparejamiento y andamiaje |
| 721521 | 4 | 2 | **no** | Servicios acústicos y de aislamiento |
| 301717 | 3 | 0 | **no** | Productos de cristal |
| 721537 | 3 | 3 | **no** | Servicios de instalación, mantenimiento y reparación de equipos y construcción de parqueaderos |
| 811018 | 3 | 0 | **no** | Ingeniería química |
| 721528 | 2 | 0 | **no** | Servicios de perforación de pozos de agua |
| 811020 | 2 | 0 | **no** | Ingeniería de minas |
| 721031 | 2 | 0 | **no** | Instalación y reparación de servicios de bandas transportadoras |
| 721533 | 2 | 1 | **no** | Mantenimiento e instalación de equipo de estación de servicio |
| 811019 | 1 | 0 | **no** | Ingeniería de petróleos y gas |

Son **55 clases** con volumen en la ventana. Las 15 del área de SECOP aparecen
todas; **las otras 40 no están en SECOP**, entre ellas la ingeniería (`8110`) y
las tres clases adjudicadas. La lista de SECOP no está sobrada: está corta.

---

## 10. Reconciliación con el RUP

*Medido el 8-dic-2026 sobre `p6dx-8zbt` (datos abiertos, sin credenciales).
**Ventana: publicación entre el 8-dic-2025 y el 8-dic-2026 (365 días).**
Territorio y modalidades de la ingesta del radar (Bogotá, Cundinamarca, Boyacá,
Antioquia; las 4 modalidades), léxico v1.1 (43 términos, negativo `SOFTWARE`).
La cosecha se verificó contra `count(*)`: 43.906 filas, 43.906 traídas, 43.903
procesos distintos (unidad de conteo: id del proceso, como el radar). Controles
de tilde: ningún departamento ni modalidad dio 0 (modalidades: 25.156 + 14.160 +
98 + 4.492 filas).*

**Qué se cruzó.** Las 431 clases UNSPSC (6 dígitos) del RUP de NEG
(certificado de la Cámara de Comercio de Bogotá, corte 31/12/2025) contra:
(a) las familias del radar (`FAMILIAS_RUP_NEG` + `CLASES_CON_ADJUDICACION_NEG`),
(b) los procesos que NEG ganó (histórico completo), (c) las 21 clases hoy
activas en las áreas de interés de SECOP y (d) el volumen del dataset en la
ventana. Todas las filas pasan por `ingerirSecop()`: no se reimplementó ningún
criterio. La medición es `scripts/sigp/rup-cruce.pozo.ts` (§10.8) y las 431
clases viajan embebidas en el script, así que cualquiera que clone el repo la
reproduce.

**Esta sección NO decide el alcance.** Entrega una lista medida y los dudosos
marcados. Qué se carga lo decide Giovanny.

### 10.0 Tres advertencias de lectura

1. **La ventana no es la de §1–§9.** Esas secciones cuentan 365 días desde el
   7-dic; esta, desde el 8-dic. Los conteos **no son idénticos**. En lo que sí
   se puede comparar —los «persistidos» de las 21 clases de referencia que
   también están en el Anexo— coinciden todos (p. ej. 2.012, 693, 532, 511).
   El denominador de §1 (43.905 procesos distintos) hoy da **43.903**; no
   investigué la causa de la diferencia de 2. **Las cifras de §9 (telecom) no
   se pueden contrastar con las de aquí:** §9 trae todo el país, cuenta el
   código exacto de 8 dígitos y usa el léxico de telecom; aquí es la **clase**
   de 6 dígitos, solo territorio y léxico NEG. No cuadran por construcción;
   no hay contradicción ni confirmación.
2. **Los valores típicos sesgan hacia abajo.** La ingesta del radar solo trae
   mínima cuantía, menor cuantía y régimen especial con ofertas; **no** la
   licitación pública, que es donde viven los contratos grandes. Una mediana de
   `precio_base` de $50M describe esas modalidades, no la clase entera.
   `precio_base` trae basura (trampa 5): 121 de 43.906 filas en 0 (0,3 %) y 0
   negativas en esta ventana y territorio. Esos procesos (43.782 de 43.903 con
   valor utilizable) no entran en ninguna mediana.
3. **El capital de trabajo ordena, no excluye.** Capital de trabajo ≈
   $1.087.612.740; techo realista de oferta sola ≈ $1.000M, estirable a
   ~$2.000M; por encima, consorcio. Se usa para ordenar (§10.3). Los
   montos del balance no se reproducen aquí.

### 10.1 Las 431 clases, en tres grupos

Criterio: la instrucción 19 da como trabajo real los segmentos **72, 81, 30, 95,
39, 40, 73 y 43**. Todo lo demás es «relleno» **salvo** lo que tiene evidencia
propia y no se puede meter ni sacar en silencio, que va a «a revisar»: el
segmento 31, y las clases fuera de la lista que hoy están activas en SECOP o que
el radar acepta por adjudicación (`831018`).

| grupo | clases RUP | con ≥1 proceso en la ventana | procesos | con léxico | NEG ganó bajo |
|---|---|---|---|---|---|
| **trabajo real** (72, 81, 30, 95, 39, 40, 73, 43) | **249** | 196 | 10.559 | 3.075 | 8 clases |
| **a revisar** (segmento 31: 43; más `831018`) | **44** | 27 | 341 | 93 | 1 clase |
| **relleno excluido** | **138** | 117 | 4.533 | 450 | 1 clase |
| **total** | **431** | 340 | 15.433 | 3.618 | 10 clases |

Las 431 cubren 15.433 de los 43.722 procesos con código (35,3 %); los otros
28.289 (64,7 %) llevan una clase que NEG no tiene en el RUP.

**Segmento 31 (hallazgo explícito).** La instrucción no lista el 31 como trabajo
real, pero `31162800` (Ferretería en general) **sí** es una de las 21 clases hoy
activas. No lo metí ni lo saqué: queda «a revisar». El RUP trae 43 clases del 31;
26 tienen volumen: 312 procesos, 90 con léxico. **Una sola clase, `311628`, pone
137 de los 312 y 56 de los 90** (y NEG ganó 2 procesos ahí). Las otras 25 con
volumen suman 175 procesos y 34 con léxico; las de más señal son `312115`
Pinturas y tapa poros (50 / 17), `311623` Ferretería de montaje (10 / 5),
`312119` Aplicadores de pintura (11 / 4) y `311615` Tornillos (9 / 2).
`312015` Cinta adhesiva trae 45 procesos y 0 con léxico.

### 10.2 La reconciliación en tres sentidos

#### Sentido 2 (el que más importa): clases de las áreas que NO están en el RUP

Verificado clase por clase, las 21:

| código | clase | ¿en el RUP? | radar hoy | procesos | con léxico | NEG ganó | descripción |
|---|---|---|---|---|---|---|---|
| `72101500` | 721015 | sí | familia | 2.012 | 966 | 11 | Servicios de apoyo para la construcción |
| `72102900` | 721029 | sí | familia | 511 | 292 | 2 | Mantenimiento y reparación de instalaciones |
| `72103300` | 721033 | sí | familia | 532 | 211 | 0 | Mantenimiento y reparación de infraestructura |
| `72151400` | 721514 | sí | familia | 9 | 6 | 0 | Construcción de recubrimientos de muros |
| `72151500` | 721515 | sí | familia | 266 | 74 | 0 | Servicios de sistemas eléctricos |
| `72151900` | 721519 | sí | familia | 53 | 20 | 0 | Albañilería y mampostería |
| `72152000` | 721520 | sí | familia | 15 | 12 | 0 | Pañetado y drywall |
| `72152200` | 721522 | sí | familia | 5 | 3 | 0 | Baldosas, terrazo, mármol y mosaicos |
| `72152300` | 721523 | sí | familia | 13 | 7 | 0 | Carpintería |
| `72152400` | 721524 | sí | familia | 20 | 8 | 0 | Montaje e instalación de ventanas y puertas |
| `72152500` | 721525 | sí | familia | 20 | 20 | 0 | Instalación de pisos |
| `72152600` | 721526 | sí | familia | 25 | 18 | 0 | Techado, paredes externas y láminas de metal |
| `72152700` | 721527 | sí | familia | 83 | 26 | 0 | Instalación y reparación de concreto |
| `72153200` | 721532 | sí | familia | 22 | 17 | 2 | Recubrimiento, impermeabilización, protección contra clima y fuego |
| `72153900` | 721539 | sí | familia | 53 | 21 | 0 | Preparación de obras de construcción |
| `81101500` | 811015 | sí | familia | 693 | 255 | 1 | Ingeniería civil |
| `81101700` | 811017 | sí | familia | 195 | 13 | 1 | Ingeniería eléctrica y electrónica |
| **`81102400`** | **811024** | **NO** | familia | 6 | 1 | 1 | Ingeniería de transmisión de energía eléctrica |
| `72153700` | 721537 | sí | familia | 3 | 3 | 1 | Instalación, mantenimiento y reparación de equipos y parqueaderos |
| `31162800` | 311628 | sí | clase adjudicada | 137 | 56 | 2 | Ferretería en general |
| `30171700` | 301717 | sí | clase adjudicada | 3 | 0 | 1 | Productos de cristal |

**Resultado: 20 de 21 están en el RUP. NO está `81102400` (clase `811024`,
Ingeniería de transmisión de energía eléctrica).** Es un error posible, vivo en
el portal si el área se activó con ese código. Lo que se sabe y lo que no:

* El RUP cargado (corte 31/12/2025) no trae `811024`. La familia `8110` del RUP
  trae solo 5 clases: `811015`, `811016`, `811017`, `811018`, `811027`.
* **Pero NEG ganó un proceso bajo esa clase** (§1.A: `CO1.REQ.10971056`,
  mínima cuantía, subestación eléctrica, Boyacá, $32,0 M). §1.A lo presentó
  como «evidencia» para incluirla. La evidencia de adjudicación y la
  habilitación por RUP son cosas distintas y aquí chocan.
* No pude determinar por qué: puede ser que el RUP se haya ampliado después del
  corte, o que el proceso no exigiera RUP (a mi entender, la mínima cuantía no
  lo exige; **no lo verifiqué contra el pliego ni con el área jurídica**). Que
  NEG haya ganado ahí **no prueba** que pueda ofertar a la clase en las demás
  modalidades.
* Queda para Giovanny: confirmar el RUP vigente y decidir si `81102400` se
  quita del área o se mantiene con la nota de que depende de un RUP actualizado.
  El radar la acepta hoy solo porque entra toda la familia `8110` (§ siguiente).

Lectura inversa: de las 11 clases bajo las que NEG ganó (24 procesos), **10 están
en el RUP** y 1 no (`811024`). Dos de las 10 no las acepta el radar ni están en
SECOP: `731521` (Mantenimiento y reparación de equipo de manufactura) y
`701717` (Riego), ambas en el RUP.

#### Sentido 3: ¿`FAMILIAS_RUP_NEG` está alineado con el RUP?

**No: queda corto, y apenas ancho.**

| | clases del RUP | detalle |
|---|---|---|
| dentro del radar | **43** | 40 por familia (`7210`: 4, `7215`: 31, `8110`: 5) + 3 por clase adjudicada (`301717`, `311628`, `831018`) |
| fuera del radar | **388** | de ellas 208 son de trabajo real |

**Corto.** De las 249 clases de trabajo real, el radar cubre **41** (16,5 %) y
deja **208** fuera: segmento 30: 66; 40: 49; 39: 29; 43: 25; 95: 13; 72: 9 (las
familias `7211`, `7212` y `7214`); 73: 9; 81: 8. Bajo esas 208 hay **4.720
procesos** en la ventana (915 con léxico) frente a 5.839 bajo las 41 que sí
cubre: el radar no ve el 45 % del volumen de trabajo real.

**Ancho.** Bajo las 3 familias el dataset trae **12 clases que NO están en el
RUP**: 207 de los 6.043 procesos que el radar persiste por familia (3,4 %).
`721545` (76), `721512` HVAC (59), `811022` (31), `811026` (17), `811024` (6),
`811021` (5), `811025` (4), `721528`, `811020`, `721031`, `721533` (2 cada una)
y `811019` (1). Es poco volumen, pero es volumen que NEG, por RUP de clase, no
podría ofertar (con la salvedad de arriba sobre modalidades sin RUP).

Las 3 clases adjudicadas están en el RUP. `831018` además es la que §1.A no
pudo reproducir: **confirmado, ninguno de los 24 procesos que NEG ganó trae ese
código** (29 procesos en la ventana, 3 con léxico).

**NEG ganó: por NIT y por nombre.** 24 procesos por NIT `900975870`; por nombre
(prefijo de razón social, solo donde el NIT viene vacío o es el propio): los
mismos 24, ninguno adicional, ninguno con otro NIT. Para NEG, entonces, el NIT
vacío no ocultó nada. Los 24 llevan código. Valor adjudicado (público, n=21):
mediana $36,4M, máximo $107,9M; **ninguno sobre $1.000M**.

#### Sentido 1: clases del RUP y de trabajo real que faltan en las áreas

Candidatas = clases del RUP, de trabajo real o «a revisar», que no están en las
21: **273** (230 de trabajo real, 43 «a revisar»). **203 tienen volumen** en la
ventana (6.230 procesos, 1.140 con léxico) y **70 no tienen ni un proceso**
(la gran mayoría tubería y accesorios `401xxx`, componentes `301xxx` y
ensambles `313xxx`; el script las lista). **156 de las 203 quedan marcadas como dudosas** (criterios en
§10.3).

### 10.3 Candidatas, con volumen, señal y valor típico

Orden: tramo de capital (A ≤ $1.000M de mediana, rango donde NEG gana sola; B
$1.000M–$2.000M; C > $2.000M, consorcio) y, dentro del tramo, clases con más
procesos con léxico primero. **El tramo casi no discrimina:** 200 de las 203
caen en A, 2 en B y 1 en C, porque las modalidades de ingesta son de valor bajo
(§10.0, punto 2). Lo que de verdad separa las clases es el volumen y la señal.
Las tres fuera de A no tienen proceso con léxico.

Columnas: «procesos» = procesos distintos con esa clase en la ventana;
«persistidos hoy» = los que el radar guarda hoy; «con léxico» = los que además
coinciden con el léxico; «señal» = con léxico / procesos; «NEG ganó» = procesos
que NEG ganó bajo la clase (histórico); «radar hoy» = si el radar ya la acepta
(`familia` o `clase`) o `no`.

**Marcas.** DUDOSO = al menos una de: *ruido* (señal < 25 % con ≥ 5 procesos),
*volumen < 5* (muy poco para juzgar), *sin nombre*, *fuera de la lista de la
instrucción* (segmento 31/83). *Mediana > $2.000M (consorcio)* no cuenta como
dudosa: ordena. «Limpia» = ninguna marca.

Se imprimen las 75 de las 203 con **al menos 5 procesos con léxico**, **o** NEG
ganó, **o** el radar ya las acepta; las otras 128 tienen 4 o menos con léxico
(la lista completa sale del script). De las 75, **36 quedan limpias y 39
dudosas**.

| clase | descripción | grupo | procesos | persistidos hoy | con léxico | señal | mediana `precio_base` | NEG ganó | radar hoy | marcas |
|---|---|---|---|---|---|---|---|---|---|---|
| `721214` | Servicios de construcción de edificios públicos especializados | real 72 | 185 | 0 | 116 | 62.7 % | $363.257.692 | 0 | no | limpia |
| `721411` | Servicios de pavimentación y superficies de edificios de infraestructura | real 72 | 365 | 0 | 112 | 30.7 % | $310.000.000 | 0 | no | limpia |
| `811118` | Servicios de sistemas y administración de componentes de sistemas | real 81 | 208 | 0 | 42 | 20.2 % | $120.595.086 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721415` | Servicios de preparación de tierras | real 72 | 93 | 0 | 40 | 43.0 % | $259.181.150 | 0 | no | limpia |
| `721540` | Servicios de edificios especializados y comercios | real 72 | 295 | 295 | 30 | 10.2 % | $28.619.103 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `951217` | Edificios y estructuras públicos | real 95 | 45 | 0 | 30 | 66.7 % | $86.024.383 | 0 | no | limpia |
| `432115` | Computadores | real 43 | 329 | 0 | 29 | 8.8 % | $40.000.000 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721021` | Control de plagas | real 72 | 348 | 348 | 27 | 7.8 % | $20.000.000 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `721211` | Servicios de construcción de edificios comerciales y de oficina | real 72 | 41 | 0 | 27 | 65.9 % | $299.999.999 | 0 | no | limpia |
| `401417` | Material de ferretería y accesorios | real 40 | 55 | 0 | 20 | 36.4 % | $30.121.500 | 0 | no | limpia |
| `721531` | Servicios de construcción de facilidades atléticas y recreativas | real 72 | 34 | 34 | 20 | 58.8 % | $255.035.426 | 0 | familia | limpia |
| `301116` | Cemento y cal | real 30 | 54 | 0 | 19 | 35.2 % | $38.989.493 | 0 | no | limpia |
| `721511` | Servicios de construcción de plomería | real 72 | 40 | 40 | 19 | 47.5 % | $211.630.545 | 0 | familia | limpia |
| `401017` | Enfriamiento | real 40 | 136 | 0 | 18 | 13.2 % | $45.520.885 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `391217` | Ferretería eléctrica y suministros | real 39 | 63 | 0 | 17 | 27.0 % | $34.600.000 | 0 | no | limpia |
| `312115` | Pinturas y tapa poros | revisar 31 | 50 | 0 | 17 | 34.0 % | $39.822.014 | 0 | no | **DUDOSO**: fuera de la lista de la instrucción |
| `432332` | Software de seguridad y protección | real 43 | 218 | 0 | 16 | 7.3 % | $20.065.006 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721513` | Servicios de pintura e instalación de papel de colgadura | real 72 | 20 | 20 | 16 | 80.0 % | $181.334.285 | 0 | familia | limpia |
| `731521` | Servicios de mantenimiento y reparación de equipo de manufactura | real 73 | 246 | 0 | 15 | 6.1 % | $28.934.926 | 1 | no | **DUDOSO**: ruido (señal < 25 %) |
| `301515` | Material para tejados y techos | real 30 | 41 | 0 | 15 | 36.6 % | $47.159.700 | 0 | no | limpia |
| `432018` | Dispositivos de almacenamiento | real 43 | 66 | 0 | 14 | 21.2 % | $75.000.000 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `391016` | Lámparas y bombillas | real 39 | 49 | 0 | 12 | 24.5 % | $49.000.000 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `811121` | Servicios de internet | real 81 | 215 | 0 | 11 | 5.1 % | $30.000.000 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `951116` | Vías de tráfico abierto | real 95 | 78 | 0 | 11 | 14.1 % | $163.287.023 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `391210` | Equipamiento para distribución y conversión de alimentación | real 39 | 66 | 0 | 11 | 16.7 % | $78.427.000 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `401715` | Tubos y tuberías comerciales | real 40 | 59 | 0 | 11 | 18.6 % | $49.025.340 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721536` | Servicios de terminado interior, dotación y remodelación | real 72 | 56 | 56 | 11 | 19.6 % | $41.037.539 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `721516` | Servicios de sistemas especializados de comunicación | real 72 | 88 | 88 | 10 | 11.4 % | $52.004.190 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `301118` | Agregados | real 30 | 49 | 0 | 10 | 20.4 % | $100.000.000 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `301115` | Concreto y morteros | real 30 | 42 | 0 | 10 | 23.8 % | $321.035.914 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `391213` | Cuadros, registros y menaje para electricidad | real 39 | 31 | 0 | 10 | 32.3 % | $40.000.000 | 0 | no | limpia |
| `432233` | Dispositivos y equipos para instalación de conectividad de redes y Datacom | real 43 | 26 | 0 | 10 | 38.5 % | $146.018.950 | 0 | no | limpia |
| `301315` | Bloques | real 30 | 16 | 0 | 10 | 62.5 % | $43.326.657 | 0 | no | limpia |
| `811016` | Ingeniería mecánica | real 81 | 57 | 57 | 9 | 15.8 % | $108.050.751 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `301617` | Suelos | real 30 | 11 | 0 | 9 | 81.8 % | $168.166.834 | 0 | no | limpia |
| `432315` | Software funcional específico de la empresa | real 43 | 134 | 0 | 8 | 6.0 % | $40.798.850 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `391116` | Iluminación exterior y artefactos | real 39 | 94 | 0 | 8 | 8.5 % | $48.837.909 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721412` | Servicios de construcción marina | real 72 | 14 | 0 | 8 | 57.1 % | $805.530.341 | 0 | no | limpia |
| `721544` | Servicios de mantenimiento y fabricación de accesorios para tuberías | real 72 | 14 | 14 | 8 | 57.1 % | $302.487.720 | 0 | familia | limpia |
| `731811` | Servicios de revestimiento | real 73 | 12 | 0 | 8 | 66.7 % | $154.879.469 | 0 | no | limpia |
| `951219` | Edificios y estructuras educacionales y de administración | real 95 | 9 | 0 | 8 | 88.9 % | $70.064.184 | 0 | no | limpia |
| `811415` | Control de calidad | real 81 | 140 | 0 | 7 | 5.0 % | $20.849.520 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721543` | Servicios de mantenimiento y reparación de equipo motivo y generación de energía eléctrica | real 72 | 46 | 46 | 7 | 15.2 % | $54.496.925 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `301217` | Materiales de construcción de caminos y carrileras | real 30 | 27 | 0 | 7 | 25.9 % | $49.000.000 | 0 | no | limpia |
| `301715` | Puertas | real 30 | 24 | 0 | 7 | 29.2 % | $55.568.530 | 0 | no | limpia |
| `391118` | Accesorios de iluminación | real 39 | 21 | 0 | 7 | 33.3 % | $42.591.743 | 0 | no | limpia |
| `391317` | Conductos eléctricos, electroductos y cables aéreos | real 39 | 17 | 0 | 7 | 41.2 % | $49.000.000 | 0 | no | limpia |
| `301219` | Materiales para estabilización y refuerzo de suelos | real 30 | 16 | 0 | 7 | 43.8 % | $158.626.571 | 0 | no | limpia |
| `391222` | Interruptores eléctricos y accesorios | real 39 | 14 | 0 | 7 | 50.0 % | $240.259.074 | 0 | no | limpia |
| `301024` | Varillas | real 30 | 13 | 0 | 7 | 53.8 % | $49.025.340 | 0 | no | limpia |
| `721210` | Servicios de construcción de edificios industriales y bodegas nuevas | real 72 | 8 | 0 | 7 | 87.5 % | $70.969.208 | 0 | no | limpia |
| `432117` | Dispositivos informáticos de entrada de datos | real 43 | 90 | 0 | 6 | 6.7 % | $58.650.673 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721529` | Servicios de montaje de acero estructural | real 72 | 26 | 26 | 6 | 23.1 % | $328.753.418 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `301036` | Productos estructurales | real 30 | 16 | 0 | 6 | 37.5 % | $164.188.756 | 0 | no | limpia |
| `301216` | Asfaltos | real 30 | 16 | 0 | 6 | 37.5 % | $62.000.000 | 0 | no | limpia |
| `301918` | Equipos y materiales para construcciones temporales y apoyo al mantenimiento | real 30 | 15 | 0 | 6 | 40.0 % | $49.000.000 | 0 | no | limpia |
| `811120` | Servicios de datos | real 81 | 59 | 0 | 5 | 8.5 % | $76.923.210 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721541` | Servicios de mantenimiento y reparación de equipo de sistemas de distribución y acondicionamiento | real 72 | 50 | 50 | 5 | 10.0 % | $67.499.979 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `432226` | Equipo de servicio de red | real 43 | 49 | 0 | 5 | 10.2 % | $172.611.013 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `391115` | Iluminación de interiores y artefactos | real 39 | 34 | 0 | 5 | 14.7 % | $336.239.380 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `721215` | Servicios de construcción de plantas industriales | real 72 | 21 | 0 | 5 | 23.8 % | $169.983.133 | 0 | no | **DUDOSO**: ruido (señal < 25 %) |
| `311623` | Ferretería de montaje | revisar 31 | 10 | 0 | 5 | 50.0 % | $56.897.937 | 0 | no | **DUDOSO**: fuera de la lista de la instrucción |
| `401716` | Tubos y tuberías industriales | real 40 | 9 | 0 | 5 | 55.6 % | $104.000.000 | 0 | no | limpia |
| `301015` | Ángulos | real 30 | 8 | 0 | 5 | 62.5 % | $490.000.000 | 0 | no | limpia |
| `721530` | Servicios de vidrios y ventanería | real 72 | 13 | 13 | 4 | 30.8 % | $78.319.712 | 0 | familia | limpia |
| `721518` | Servicios de mantenimiento y reparación de instalación de máquinas | real 72 | 115 | 115 | 3 | 2.6 % | $49.000.000 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `831018` | Servicios eléctricos | revisar 83 | 29 | 29 | 3 | 10.3 % | $122.321.258 | 0 | clase | **DUDOSO**: fuera de la lista de la instrucción; ruido (señal < 25 %) |
| `721517` | Servicios de instalación de sistemas de seguridad física e industrial | real 72 | 26 | 26 | 3 | 11.5 % | $98.301.492 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `811027` | Servicios de diseño e ingeniería de sistemas instrumentados de control | real 81 | 12 | 12 | 3 | 25.0 % | $60.686.553 | 0 | familia | limpia |
| `721535` | Servicios de limpieza estructural externa | real 72 | 8 | 8 | 3 | 37.5 % | $270.232.775 | 0 | familia | limpia |
| `721521` | Servicios acústicos y de aislamiento | real 72 | 4 | 4 | 2 | 50.0 % | $118.588.069 | 0 | familia | **DUDOSO**: volumen < 5 |
| `721542` | Servicios de mantenimiento y reparación de instalación de instrumentación | real 72 | 24 | 24 | 1 | 4.2 % | $40.968.030 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `721510` | Servicios de construcción y mantenimiento de calderas y hornos | real 72 | 23 | 23 | 1 | 4.3 % | $77.800.415 | 0 | familia | **DUDOSO**: ruido (señal < 25 %) |
| `721534` | Servicios de aparejamiento y andamiaje | real 72 | 4 | 4 | 0 | 0.0 % | $69.137.250 | 0 | familia | **DUDOSO**: volumen < 5 |
| `811018` | Ingeniería química | real 81 | 3 | 3 | 0 | 0.0 % | $118.666.715 | 0 | familia | **DUDOSO**: volumen < 5 |

**Nota de lectura de las que el radar ya acepta (`familia`).** `721540`,
`721021`, `721516`, `721518`, `721536`, `721541`, `721543` y `811016` no
necesitan entrar al radar: ya entran. Lo que se mide aquí es si valen la pena
en **el área de SECOP**. Varias son ruido (`721021` Control de plagas: 348
persistidos, 7,8 % de señal; `721540`: 295, 10,2 %; `721518`: 115, 2,6 %). Si se
agregaran al área tal cual, el feed oficial traería ese ruido.

**Lo que no hay.** De las candidatas con volumen, NEG solo ganó bajo `731521`
(1 proceso; 246 procesos en la ventana, 6,1 % de señal: ruido). **No hay una
sola candidata limpia con proceso ganado.** El criterio de inclusión de
`CLASES_CON_ADJUDICACION_NEG` («evidencia por adjudicación») no respalda
ninguna de las limpias; son candidatas por volumen y señal, no por evidencia.

### 10.4 Lo que se excluyó como relleno, y por qué

138 clases, 4.533 procesos en la ventana, 450 con léxico. **No se esconden:** la
lista clase por clase (código, volumen, nombre) la imprime el script. Razón de
la exclusión: no pertenecen a los segmentos que la instrucción 19 considera
trabajo real de NEG (suministro de maquinaria, químicos, agricultura, mobiliario,
servicios administrativos, etc.). Etiquetas de segmento aproximadas.

| segmento | qué es | clases RUP | con volumen | procesos | con léxico | NEG ganó |
|---|---|---|---|---|---|---|
| 10 | Material vivo vegetal y animal | 2 | 2 | 40 | 6 | 0 |
| 11 | Minerales, textiles y materiales no comestibles | 6 | 6 | 112 | 27 | 0 |
| 12 | Químicos y gases | 9 | 3 | 10 | 3 | 0 |
| 13 | Resinas, caucho y espumas | 3 | 3 | 7 | 0 | 0 |
| 20 | Maquinaria de minería y perforación | 4 | 3 | 14 | 0 | 0 |
| 21 | Maquinaria agrícola y forestal | 1 | 1 | 3 | 0 | 0 |
| 22 | Maquinaria de construcción | 5 | 4 | 86 | 10 | 0 |
| 23 | Maquinaria industrial y manufactura | 15 | 9 | 39 | 8 | 0 |
| 24 | Manejo de materiales y transporte interno | 5 | 5 | 158 | 13 | 0 |
| 25 | Vehículos | 2 | 2 | 5 | 0 | 0 |
| 26 | Generación y distribución de energía (equipo) | 2 | 2 | 99 | 30 | 0 |
| 27 | Herramientas y maquinaria general | 14 | 13 | 190 | 21 | 0 |
| 32 | Componentes electrónicos | 10 | 9 | 70 | 7 | 0 |
| 41 | Laboratorio y medición | 1 | 1 | 3 | 0 | 0 |
| 42 | Equipo médico | 1 | 1 | 27 | 0 | 0 |
| 45 | Imprenta y fotografía | 2 | 2 | 41 | 0 | 0 |
| 46 | Defensa y seguridad | 4 | 4 | 424 | 13 | 0 |
| 47 | Limpieza | 2 | 2 | 69 | 6 | 0 |
| 52 | Electrodomésticos y electrónica de consumo | 8 | 7 | 147 | 12 | 0 |
| 55 | Publicaciones | 2 | 1 | 26 | 4 | 0 |
| 56 | Muebles y mobiliario | 15 | 14 | 311 | 34 | 0 |
| 70 | Agricultura y pesca (servicios) | 6 | 6 | 174 | 33 | 1 |
| 71 | Minería y petróleo (servicios) | 2 | 1 | 15 | 1 | 0 |
| 76 | Limpieza industrial (servicios) | 5 | 5 | 323 | 28 | 0 |
| 77 | Medio ambiente (servicios) | 1 | 1 | 69 | 0 | 0 |
| 80 | Gestión y administración (servicios) | 4 | 4 | 1683 | 153 | 0 |
| 83 | Servicios públicos y de utilidad (sin `831018`, que va en «a revisar») | 3 | 3 | 241 | 35 | 0 |
| 86 | Educación (servicios) | 1 | 1 | 12 | 0 | 0 |
| 92 | Defensa y orden público | 2 | 1 | 87 | 6 | 0 |
| 94 | Organizaciones | 1 | 1 | 48 | 0 | 0 |

El RUP de NEG trae esas 138 clases, pero que estén en el RUP no las hace
trabajo real. **Excluidas, pero dignas de una segunda mirada por Giovanny**
(señal o evidencia propia):

* `701717` Riego (segmento 70): **NEG ganó 1 proceso** (`CO1.REQ.9012709`,
  §1.A) y está en el RUP; el radar no la acepta. Cae en «relleno» solo por la
  regla de segmento, pero §1.A la presenta como evidencia con 22 procesos y 3
  con léxico. Es la tensión más clara entre la regla de la instrucción y la
  evidencia.
* `801016` Gerencia de proyectos: 387 procesos, 72 con léxico (más que muchas
  candidatas limpias). Probablemente interventoría o gerencia de obra.
* `801015` Consultoría de negocios y administración: 293 / 30. `831015`
  Acueducto y alcantarillado: 163 / 28. `261216` Cables eléctricos: 91 / 28
  (más cercano al segmento 39). `701117` Parques y jardines: 62 / 16.
  `561017` Muebles de oficina: 119 / 16.
* `801116` Personal temporal: 920 procesos, 48 con léxico. Es la clase de mayor
  volumen del relleno; la señal (5,2 %) dice que es ruido.

### 10.5 Dudosos para Giovanny

1. **`81102400`** (en el área hoy, no está en el RUP): decidir si se mantiene.
   Ver §10.2.
2. **`83101800`**: el radar la acepta por «clase adjudicada»; la adjudicación no
   se reproduce (0 de 24). Está en el RUP (29 procesos, 3 con léxico).
3. **`731521` y `701717`**: NEG ganó, están en el RUP, el radar no las acepta;
   la primera es ruido (6,1 %), la segunda cae en relleno por segmento.
4. **Segmento 31 completo** (43 clases): la instrucción no lo lista, pero
   `31162800` está activa. Una sola clase (`311628`) pone casi la mitad del
   volumen y de la señal.
5. **Segmento 43 (25 clases del RUP, 24 con volumen, 1.363 procesos):** la señal
   es baja (117 con léxico). Lo grande es hardware y software de TI (`432115`
   Computadores: 329 procesos, 29 con léxico, 8,8 %; `432332` Software de
   seguridad: 218 / 16; `432315`: 134 / 8). Lo que más se acerca al telecom de §9 son
   las clases de equipo de red `432233`, `432226`, `432217` y `432225`. Contrastar con §9 antes de cargar.
6. **Segmentos 30, 39 y 40 son mayoritariamente suministro** (cemento, agregados,
   tubería, lámparas, ferretería eléctrica), no obra. Están en la lista de la
   instrucción, pero el léxico de NEG acierta poco en buena parte de ellas (la
   señal va de 0 % a 100 % y muchas clases quedan bajo 25 %). Estos tres
   segmentos aportan 67 de las 156 dudosas (43 %); el 31 aporta 26 y el 43, 22.
7. **Familias `7211`/`7212`/`7214` y `95xx`** (construcción de edificios,
   pavimentación, edificaciones): son las mejores por señal (`721214` 62,7 %,
   `721211` 65,9 %, `951219` 88,9 %) y **no tienen un solo proceso ganado**
   (confirma §8). Son la apuesta más grande y la menos respaldada.
8. **`721021` Control de plagas**, `721540`, `721518`: ya entran por familia,
   son ruido. No son «a añadir» sino «a vigilar».
9. **Nombres:** 421 de las 431 clases traen nombre en `f789-7hwg` (SECOP I, no el
   selector de SECOP II). Sin nombre: `232418`, `401737`, `401739`–`401745` y
   `401747`; ninguna tiene procesos en la ventana.

### 10.6 Lo que no cuadró, y afirmaciones previas que esta medición matiza

* **`81102400` ya no es solo «evidencia».** §1.A la lista como evidencia (NEG
  ganó) y no mira el RUP. Contra el RUP, **no está**.
* **El radar no está «alineado»:** deja fuera 208 de las 249 clases de trabajo
  real. §0 y §6 hablan de igualar SECOP con el radar; esta medición dice que el
  radar mismo es más estrecho que el RUP.
* **Denominador:** §1 dice 43.905 procesos; hoy 43.903 (ventana un día
  desplazada). No investigué la causa.
* **Confirmado:** `83101800` sin proceso reproducible (§1.A); 22 de 24 procesos
  ganados caen dentro del radar (§0); las 21 de referencia coinciden con el
  Anexo; `73152100` y `70171700` no entran al radar y sí están en el RUP.
* **Cifras de §9 no contrastadas** (ver §10.0). No son una confirmación.

### 10.7 Lo que NO se pudo medir

* Si SECOP II empareja por clase o por código exacto (§0): sigue abierta. Esta
  sección cuenta por clase.
* Si el RUP vigente hoy difiere del certificado del 31/12/2025.
* Si los procesos ganados sin RUP exigido (mínima cuantía, régimen especial)
  habilitan o no la clase para otras modalidades.
* El valor típico de la licitación pública: queda fuera de la ingesta del radar,
  y por eso la mediana de cada clase está sesgada a la baja.
* Si las clases con 0 procesos tienen demanda real: la ventana es de un año y
  el territorio es de 4 departamentos.

### 10.8 Cómo se recalcula

```
npx vitest run --config vitest.rup-cruce.config.ts
```

El script es `scripts/sigp/rup-cruce.pozo.ts` (`*.pozo.ts`, fuera de la suite
por salir a la red) y se corre desde la raíz de `sst-panel-web`. Tarda unos 2–3
minutos. La ventana está fija (8-dic-2025 a 8-dic-2026) para que sea
reproducible; para moverla se cambian `DESDE` y `HASTA` en el script. Imprime
los controles de tilde por departamento y modalidad (si alguno da 0, es la
tilde), las 431 clases por grupo, la verificación de las 21, la alineación de
familias, la lista completa de candidatas y la lista completa de relleno.
