# Limpieza de la PUERTA — qué clases UNSPSC ajenas excluir en la entrada

**Esto es una medición para decidir, no una decisión.** Giovanny decide clase
por clase; el cambio de entrada va en una instrucción aparte. Nada de lo que
hay acá se aplicó.

Medición: `scripts/sigp/puerta-clases.pozo.ts`
(`npx vitest run --config vitest.puerta.config.ts`).
Ventana fija **2025-12-09 → 2026-12-09** (365 días), léxico **v1.1**, la misma
ventana de la medición del vocabulario, para que los números se puedan
comparar.

---

## 0 · Por qué existe esta medición

El arreglo del 1b (#330, mergeado en `1d35ff8`) dejó de retirar lo que entró
por código: pasó de retirar 159 a 41 sobre 422 documentos. Es lo correcto —el
retiro debe reflejar la entrada— pero dejó a la vista que **la puerta admite
basura ajena**: extintores, cómputo, laboratorio, ascensores, fumigación. Entra
porque la entidad radicó el proceso bajo una clase UNSPSC que sí está en el RUP
de NEG.

El lugar de ese filtro es la **entrada**, no el retiro. Esta medición es para
decidirlo.

---

## 1 · El tamaño de lo que está en juego

| | procesos |
|---|---|
| filas cosechadas en la ventana | **44.913** |
| procesos que HOY entran por la puerta | **6.385** |
| de esos, entraron sin código reconocido (por texto) | **2** |
| clases UNSPSC distintas que admiten al menos un proceso | **55** |

Dos cosas que conviene leer juntas:

- **La puerta es un filtro de CÓDIGO, casi en su totalidad.** De 6.385 que
  entran, 6.383 traían un código reconocido y solo **2** entraron por texto. El
  léxico casi no abre la puerta: la abre el UNSPSC.
- Por eso una exclusión por clase es una palanca grande: toca el 99,97 % de lo
  que entra.

---

## 2 · El método, y cuál de las tres etiquetas es mía

Toda fila pasa por `ingerirSecop()`: el criterio real decide quién entra. Acá
no se reimplementa el clasificador (ese es el defecto «A.2b» de
`scripts/sigp/pozo-vivo.pozo.ts`).

Las etiquetas con las que se juzga cada clase son tres, y solo una es mía:

1. **El nombre oficial de la clase** (dataset `f789-7hwg` de Colombia Compra).
   No lo escribí yo. Una clase llamada «Control de plagas» dice qué ES la
   clase, independiente de cómo la use una entidad.
2. **Los antecedentes de NEG**: procesos que NEG ganó (histórico completo de
   SECOP, por NIT y por nombre del adjudicatario) y el histórico del área
   comercial. Tampoco los escribí yo.
3. **Mi lectura por palabra clave** de los objetos. Esta **sí es mía** y se
   marca así en cada tabla. Sirve para ordenar y muestrear; **no** es prueba.

El veredicto A/B se apoya en 1 y 2. El 3 solo acompaña.

### 2.1 · El histórico del área comercial, y qué tanto pegó

| | |
|---|---|
| filas con objeto | **512** |
| hojas leídas · hojas sin columna OBJETO | 12 · 3 |
| presentadas | **118** |
| leídas y **NO** presentadas | **206** |
| filas pegadas con SECOP por referencia del proceso | **449 (88 %)** |
| clases con presentación de NEG · clases leídas-y-no-presentadas | 36 · 54 |

El pegado es **parcial a propósito y se dice**: los números del histórico están
escritos a mano («INVITACION PÚBLICA No 011», «34») y no todos son la
referencia con la que SECOP publica. Lo que no pega no se adivina.

De esos archivos **no sale ningún nombre de tercero a este repositorio**: se
usan el número de proceso, el objeto y el estado.

---

## 3 · Clase por clase: qué entra por cada una

«núcleo», «ajenos» y «sin palabra» son **mi lectura** por palabra clave.

| clase | entran | con léxico | núcleo | ajenos | NEG ganó | presentó | leyó-y-no | RUP | nombre oficial |
|---|---|---|---|---|---|---|---|---|---|
| 721015 | 2073 | 1002 | 1023 | 300 | 11 | 20 | 49 | sí | Servicios de apoyo para la construcción |
| 811015 | 714 | 270 | 471 | 62 | 1 | 3 | 9 | sí | Ingeniería civil |
| 721033 | 545 | 217 | 186 | 27 | 0 | 5 | 5 | sí | Mantenimiento y reparación de infraestructura |
| 721029 | 531 | 304 | 241 | 24 | 2 | 9 | 24 | sí | Mantenimiento y reparación de instalaciones |
| **721021** | **353** | 26 | 53 | **239** | **0** | **0** | **0** | sí | **Control de plagas** |
| 721540 | 298 | 29 | 112 | 83 | 0 | 1 | 2 | sí | Edificios especializados y comercios |
| 721515 | 279 | 79 | 171 | 10 | 0 | 5 | 8 | sí | Servicios de sistemas eléctricos |
| 811017 | 201 | 13 | 41 | 95 | 1 | 1 | 0 | sí | Ingeniería eléctrica y electrónica |
| 311628 | 140 | 57 | 70 | 9 | 2 | 0 | 0 | sí | Ferretería en general |
| **721518** | **121** | 3 | 15 | 51 | **0** | **0** | **0** | sí | **Mantenimiento de instalación de máquinas** |
| **721516** | **89** | 8 | 11 | 13 | **0** | **0** | **0** | sí | **Sistemas especializados de comunicación** |
| 721527 | 84 | 26 | 36 | 1 | 0 | 0 | 4 | sí | Instalación y reparación de concreto |
| **721545** | **77** | 6 | 10 | **48** | **0** | **0** | **0** | NO | **Mantenimiento e instalación de equipo pesado** |
| 721512 | 62 | 19 | 16 | 19 | 0 | 0 | 0 | NO | HVAC, calefacción, enfriamiento y aire acondicionado |
| 811016 | 58 | 9 | 7 | 23 | 0 | 0 | 0 | sí | Ingeniería mecánica |
| 721519 | 57 | 22 | 47 | 0 | 0 | 1 | 1 | sí | Albañilería y mampostería |
| 721536 | 55 | 12 | 19 | 31 | 0 | 1 | 3 | sí | Terminado interior, dotación y remodelación |
| 721539 | 54 | 22 | 40 | 2 | 0 | 0 | 3 | sí | Preparación de obras de construcción |
| 721541 | 50 | 5 | 14 | 8 | 0 | 0 | 0 | sí | Equipo de sistemas de distribución y acondicionamiento |
| 721543 | 47 | 6 | 24 | 11 | 0 | 0 | 2 | sí | Equipo motriz y generación de energía eléctrica |
| 721511 | 41 | 20 | 31 | 2 | 0 | 0 | 1 | sí | Construcción de plomería |
| 721531 | 34 | 20 | 18 | 1 | 0 | 0 | 0 | sí | Facilidades atléticas y recreativas |
| 811022 | 33 | 12 | 15 | 8 | 0 | 0 | 0 | NO | Ingeniería de transporte |
| 831018 | 30 | 3 | 9 | 4 | 0 | 2 | 0 | sí | Servicios eléctricos |
| 721517 | 27 | 4 | 5 | 8 | 0 | 1 | 0 | sí | Sistemas de seguridad física e industrial |
| 721529 | 26 | 6 | 13 | 1 | 0 | 0 | 2 | sí | Montaje de acero estructural |
| 721526 | 25 | 19 | 14 | 0 | 0 | 2 | 1 | sí | Techado, paredes externas y láminas de metal |
| **721542** | **25** | 1 | 3 | **16** | **0** | **0** | **0** | sí | **Instalación de instrumentación** |
| **721510** | **24** | 1 | 4 | 1 | **0** | **0** | **0** | sí | **Calderas y hornos** |
| 721513 | 22 | 16 | 9 | 0 | 0 | 1 | 1 | sí | Pintura e instalación de papel de colgadura |
| 721532 | 21 | 16 | 15 | 0 | 2 | 2 | 2 | sí | Recubrimiento e impermeabilización |
| 721524 | 20 | 8 | 11 | 0 | 0 | 0 | 1 | sí | Montaje e instalación de ventanas y puertas |
| 721525 | 19 | 19 | 15 | 0 | 0 | 0 | 0 | sí | Instalación de pisos |
| 811026 | 17 | 3 | 6 | 2 | 0 | 0 | 0 | NO | Servicios de muestreo |
| 721520 | 15 | 12 | 8 | 0 | 0 | 0 | 2 | sí | Pañetado y drywall |
| 721544 | 14 | 8 | 12 | 0 | 0 | 0 | 0 | sí | Accesorios para tuberías |
| 721523 | 13 | 7 | 5 | 1 | 0 | 0 | 1 | sí | Carpintería |
| 721530 | 13 | 4 | 7 | 0 | 0 | 0 | 0 | sí | Vidrios y ventanería |
| 811027 | 12 | 3 | 5 | 1 | 0 | 0 | 0 | sí | Sistemas instrumentados de control |
| 721514 | 9 | 6 | 8 | 0 | 0 | 0 | 1 | sí | Recubrimientos de muros |
| 721535 | 8 | 3 | 6 | 1 | 0 | 0 | 0 | sí | Limpieza estructural externa |
| 811024 | 6 | 1 | 4 | 0 | 1 | 1 | 0 | NO | Ingeniería de transmisión de energía eléctrica |
| 721522 | 5 | 3 | 2 | 0 | 0 | 0 | 2 | sí | Baldosas, terrazo, mármol y mosaicos |
| 811018 | 5 | 0 | 0 | 1 | 0 | 0 | 0 | sí | Ingeniería química |
| 811021 | 5 | 5 | 0 | 0 | 0 | 0 | 0 | NO | Ingeniería de océanos |
| 811025 | 4 | 1 | 2 | 0 | 0 | 0 | 0 | NO | Servicios de permisos |
| 721534 | 4 | 0 | 3 | 0 | 0 | 0 | 0 | sí | Aparejamiento y andamiaje |
| 301717 | 3 | 0 | 0 | 0 | 1 | 1 | 0 | sí | Productos de cristal |
| 721537 | 3 | 3 | 2 | 0 | 1 | 1 | 0 | sí | Equipos y construcción de parqueaderos |
| 721521 | 3 | 1 | 1 | 1 | 0 | 0 | 0 | sí | Acústicos y de aislamiento |
| 721533 | 2 | 1 | 2 | 0 | 0 | 0 | 0 | NO | Equipo de estación de servicio |
| 721528 | 2 | 0 | 2 | 0 | 0 | 0 | 0 | NO | Perforación de pozos de agua |
| 811020 | 2 | 0 | 2 | 0 | 0 | 0 | 0 | NO | Ingeniería de minas |
| 721031 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | NO | Bandas transportadoras |
| 811019 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | NO | Ingeniería de petróleos y gas |

**37 clases no tienen ningún antecedente de NEG** (no ganó, no presentó, no es
clase con adjudicación probada) y entran **1.353** procesos por ellas.

---

## 4 · ⚠ La regla mecánica de la instrucción no sirve sola, y conviene decirlo

El criterio propuesto era marcar como seguras las clases con «~0 trabajo real de
NEG y alto ruido ajeno». Aplicada mecánicamente sobre mis contadores
(`con léxico == 0` **y** `núcleo == 0`), eso selecciona **3 clases y 8
procesos**: ingeniería química, bandas transportadoras y petróleos. Inútil.

No es que la regla esté mal: es que **mi contador de «trabajo real» no sirve
como prueba**. Mi lista de palabras de núcleo incluye AGUA POTABLE,
INSTALACIONES, ADECUACION, REDES — y un contrato de fumigación que incluye
«lavado y desinfección de tanques de almacenamiento de agua potable» las toca
todas. El contador dice «cuesta 26» cuando el costo real es cero.

Por eso la medición imprime, para cada clase candidata, **los objetos concretos
que coinciden con el léxico**: el costo se mira, no se cree. Un número de costo
que nadie puede revisar no es una medición.

---

## 5 · La tabla de decisión, con las dos direcciones

Para cada clase sin antecedente: **qué deja fuera** y **qué cuesta**. El costo
nominal es el conteo de coincidencias con el léxico; el **costo real** sale de
mirar esos objetos uno por uno (§4), y se dice aparte.

### 5.1 · Grupo A — candidatas a excluir en la entrada

| clase | deja fuera | costo nominal | costo real, mirado | nombre oficial |
|---|---|---|---|---|
| **721021** | **353** | 26 | **≈ 0** — los 26 son fumigación, desratización y control de vectores; tocan el léxico solo de refilón («tanques de agua potable», «planta física») | Control de plagas |
| **721545** | **77** | 6 | **≈ 0** — los 6 son maquinaria amarilla y parque automotor de municipios | Mantenimiento e instalación de equipo pesado |
| **721518** | **121** | 3 | **muy bajo** — herramientas, equipos menores y un contrato de eventos; el grueso son gimnasios, simuladores, cajeros y aire acondicionado | Mantenimiento de instalación de máquinas |
| **721516** | **89** | 8 | **bajo, con una duda** — hay mantenimiento de casco de buque en dique seco (naval) y videovigilancia; también «adecuaciones de la sala de profesores», que sí podría ser de NEG | Sistemas especializados de comunicación |
| 721542 | 25 | 1 | bajo — instrumentación | Instalación de instrumentación |
| 721510 | 24 | 1 | bajo — calderas y hornos | Calderas y hornos |
| 811026 | 17 | 3 | bajo | Servicios de muestreo |
| 811018 · 811019 · 811020 · 811021 · 811025 · 721031 · 721533 · 721528 | 23 en total | 6 | bajo — química, petróleos, minas, océanos, permisos, bandas transportadoras, estación de servicio, pozos de agua | (varias) |

**Si se excluyeran solo 721021 y 721545: salen 430 procesos (6,7 % de los
6.385) y no se pierde nada medible.** Son las dos únicas donde el nombre
oficial de la clase y los objetos coinciden en que la clase **es** la cosa
ajena.

### 5.2 · ⚠ Grupo B — NO excluir: son clases legítimas de NEG

Estas aparecen «sin antecedente» solo porque el pegado del histórico es
parcial, pero sus objetos son trabajo de NEG sin ambigüedad. Excluirlas sería
exactamente el error que la instrucción quiere evitar.

| clase | entran | lo que se perdería | nombre oficial |
|---|---|---|---|
| 721527 | 84 | box culvert sobre quebrada, andenes, reforzamiento de edificio, obras de bioingeniería | Instalación y reparación de concreto |
| 721539 | 54 | cubiertas, tramo vial, adecuaciones locativas | Preparación de obras de construcción |
| 721511 | 41 | alcantarillado, canalización de aguas lluvias, sistemas hidráulicos | Construcción de plomería |
| 721531 | 34 | piscina y coliseo municipal, pista de ciclomontañismo, infraestructura física | Facilidades atléticas y recreativas |
| 721543 | 47 | **subestación eléctrica, tableros, postes de iluminación** | Equipo motriz y generación de energía eléctrica |
| 721541 | 50 | infraestructura hidráulica, mecánica, eléctrica y redes | Equipo de distribución y acondicionamiento |
| 721512 | 62 | estaciones de monitoreo de calidad de agua, infraestructura del SENA | HVAC y aire acondicionado |
| 811016 | 58 | sistema hidráulico y de ventilación del Archivo General | Ingeniería mecánica |
| 811022 | 33 | obra vial | Ingeniería de transporte |

Las cuatro últimas son **mixtas**: la clase tiene nombre de oficio ajeno
(HVAC, mecánica, transporte) pero los objetos que coinciden con el léxico son
electromecánica e hidráulica, que sí es lo de NEG. Aquí excluir **sí cuesta**.

---

## 6 · Lo que esto deja para decidir

1. **721021 (Control de plagas) — 353 procesos.** Es la decisión clara: una
   clase que literalmente es fumigación, cero antecedentes de NEG en toda la
   historia de SECOP y del área comercial, y cero costo real al mirarla.
   Explica sola **el 26 %** de lo que la puerta admite sin que nadie lo quiera.
2. **721545 (Equipo pesado) — 77 procesos.** Misma forma, un orden de magnitud
   menos.
3. **721518 y 721516 — 210 procesos.** Mayormente ajenas; hay que aceptar
   perder algún caso suelto.
4. **Las mixtas (721512, 811016, 811022, 721542, 721510) — 182 procesos.**
   Aquí la pregunta no es de medición sino de negocio: ¿NEG hace aire
   acondicionado, calderas e instrumentación? Si la respuesta es no, se
   excluyen y se pierde poco; si es sí, se quedan. **No la contesto yo.**
5. **Las del grupo B no se tocan.**

### 6.1 · Dónde se haría el cambio, cuando se decida

`FAMILIAS_RUP_NEG` (`src/utils/sigp/secopConsulta.ts:93`) admite por familia de
4 dígitos; `origenCodigoNeg` (`src/utils/sigp/secopMapeo.ts:626`) es quien
reconoce el código. Una exclusión por clase necesita una lista negativa de
clases de 6 dígitos evaluada **antes** de la familia, con su propia señal
—como `CLASES_CON_ADJUDICACION_NEG` tiene la suya— para que el aporte de la
decisión se pueda medir corrida por corrida en vez de quedar diluido.

**Eso no está hecho y no debe hacerse hasta que Giovanny decida clase por
clase.**

---

## 7 · Controles

- `entran 6.385 = por clase 6.383 + sin código 2` (verificado con `expect`).
- Toda clase listada pertenece a una familia del radar o es clase con
  adjudicación probada (verificado clase por clase con `expect`).
- Cosecha completa: 44.913 filas leídas contra 44.913 declaradas, verificado
  con `verificarCosecha`.
- Ventana y léxico fijos: 2025-12-09 → 2026-12-09, v1.1.

---

## 8 · Lo decidido y construido

Giovanny decidió clase por clase sobre la medición de arriba. Esta sección
registra qué quedó en el código y qué sigue abierto.

### 8.1 · La lista negra, y por qué va donde va

`CLASES_EXCLUIDAS_NEG` en `src/utils/sigp/secopMapeo.ts`, evaluada **antes** de
la familia en `clasificarProceso`. Si corriera después no correría nunca: estas
clases están **dentro** de las familias del RUP, así que la primera rama ya las
habría dado por `si`. Hay un test de control negativo que lo fija.

Lleva **señal propia**, `codigo_en_clase_excluida`, y no `codigo_fuera_de_familia`
—que es lo que saldría solo—. No es lo mismo «este código nunca fue nuestro»
que «este código es de nuestra familia y lo sacamos a propósito»: con señal
propia el aporte de la lista se mide corrida por corrida, igual que el de
`CLASES_CON_ADJUDICACION_NEG`.

El registro conserva `familia: 'familia_neg'` y `origen_codigo: 'familia'`, que
es la verdad: el código **sí** estaba en una familia de NEG. Y
`descartado_con_texto_coincidente` guarda si el texto coincidía — el **costo**
de la exclusión, el número que hay que poder mirar en tres meses.

**No se duplica en la consulta SoQL.** Se podría agregar un `NOT starts_with`
a `clausulaFamilias` y ahorrar filas; no se hace, porque el radar ingiere en
modo `radar` donde esa cláusula ni corre, y tener el criterio en dos lugares es
tener dos criterios que pueden separarse sin que nada avise.

### 8.2 · Las tres que quedaron excluidas

| clase | procesos que deja fuera | nombre oficial |
|---|---|---|
| 721545 | 77 | Mantenimiento e instalación de equipo pesado |
| 721510 | 24 | Calderas y hornos — NEG no hace calderas |
| 721542 | 25 | Instalación de instrumentación — NEG no hace instrumentación |

**126 procesos** de los 6.385 que la puerta admitía (2,0 %).

### 8.3 · ⚠ 721021 (Control de plagas) NO quedó excluida, y no es un olvido

Era la candidata grande —353 procesos, el 26 % de lo que entraba, cero
antecedentes de NEG— y venía confirmada. Su propio caveat pedía revisar los 353
objetos uno a uno antes de cerrar la lista, porque la exclusión es por código
**principal**. Al revisarlos apareció esto:

De los **326 contratos distintos** de la clase (los 353 procesos incluyen fases
del mismo contrato; contarlos por proceso infla el presupuesto al doble o al
triple):

| grupo | contratos | presupuesto |
|---|---|---|
| **Aerocivil + obra civil** | **17** | **$9.880.041.912** |
| aeropuerto, sin señal de obra (rocería de lotes y estaciones) | 6 | $1.198.077.534 |
| fumigación y sanidad | 303 | $11.440.584.574 (mediana **$17.000.000**) |

Los 17 son mantenimiento de **canales de drenaje de aguas lluvias**,
**cerramiento perimetral**, **franjas y zonas de seguridad**, **lado aire** y
áreas no concesionadas, en los aeropuertos de Valledupar, Plato, Tumaco, Pasto,
Armenia, Popayán, Buenaventura, Barranquilla y Santa Marta. Van de $70M a
$1.500M.

**Y la salvaguarda no los cubre.** Se verificó en SECOP, proceso por proceso,
que traen `V1.72102100` en **todas** sus fases y **ningún otro código
principal**: no hay código de obra civil por el que entren igual. Excluir la
clase los pierde enteros.

Tampoco los separa el monto: hay un contrato de saneamiento ambiental
(desinfección, desinsectación, desratización) de **$1.025.000.000**, por encima
de la mayoría de los de aeropuerto. Un umbral de presupuesto dejaría entrar ese
y seguiría perdiendo los de $300M.

**Decisión de Giovanny (14-dic-2026): 721021 queda DENTRO, no se excluye.** Los 303
contratos de fumigación quedan como ruido visible y se bajarán con la capa de
orden —el historial de trabajo—, no botándolos en la puerta. Perder 17
contratos reales de obra civil para ahorrarse 303 de ruido no era un buen
cambio.

Hay un test que fija que 721021 **no** está en la lista, para que nadie
«complete» la lista sin leer esta medición.

### 8.4 · Lo que resolvió la lectura de las dos clases en duda

**721518 — NO se excluye.** De sus 121 procesos, **7 son plantas eléctricas y
subestaciones** (Biblioteca Pública Piloto de Medellín, Escuela Tecnológica,
conjuntos residenciales, Unidad Administrativa), que es exactamente la
excepción que Giovanny marcó. Dato de contexto: el grueso de ese trabajo vive
en otras clases — 721515 (61), 721015 (21), 721543 (14), 811017 (9) —, así que
721518 aporta 7 de 130; pero 7 contratos reales no son cero.

**721516 — NO se excluye.** De sus 89, **5 son datacenter, rack de
comunicaciones y cableado estructurado** (Alcaldía de Gachancipá, Armada
Nacional, Policía Metropolitana del Valle de Aburrá), que es la
infraestructura de telecomunicaciones que NEG sí hace. Lo claramente ajeno
—casco de buque en dique seco, videovigilancia pura— se queda dentro de la
clase y se manejará con la capa de orden.

### 8.5 · Lo que sigue sin tocarse

721512 (HVAC/aire acondicionado) se queda: NEG hace aire acondicionado. Todo el
grupo B de §5.2 se queda. El 1c y la bandera de manifestación no se tocaron.
