# El escape de telecom: código suelto y categorías secundarias

Medición y construcción, 19-dic-2026. Mide lo que el cambio hace **antes** de
desplegarlo. Nada de esto está en producción: el PR queda abierto sin mergear.

## 1. Qué se cerró

Dos escapes distintos, que se parecen pero no son lo mismo.

**(a) El código suelto `43222903`** («torres de comunicaciones»). Vive en la
familia 43, que es de equipo de cómputo y telecomunicaciones y está cerrada a
propósito. Se acepta el código exacto, no su clase ni su familia.

**(b) Las categorías secundarias.** La entidad declara varias categorías por
proceso; hasta ahora el radar solo leía la principal. Un proceso puede tener de
principal un código ajeno y declarar de secundario uno nuestro.

## 2. Lo que decide cada nivel

| Nivel | Qué entra | Veredicto |
|---|---|---|
| Familia RUP (`7210`, `7215`, `8110`) de principal | prefijo | `si` |
| Clase con adjudicación de principal | prefijo | `si` |
| Código aceptado (`43222903`) de principal | **igualdad exacta** | `si` |
| Cualquiera de los tres en una categoría **secundaria** **Y** el texto coincide con el léxico de NEG **o** con el de telecom/alturas | | `probable`, señal `codigo_en_secundarios` |

El secundario **no basta solo**: se exigen código y texto. Por qué, y qué cuesta,
está medido en §4. Si el secundario coincide y el texto no, el proceso cae por su
código principal (`codigo_fuera_de_familia`) y queda contado ahí.

El secundario nunca produce `si`. La razón es de significado: un secundario dice
que el proceso **incluye** esto, no que **sea** esto. Por eso lleva señal propia
—`codigo_en_secundarios`— y no se mezcla con `texto_coincide`: la evidencia es
de otra clase, acá habló un código declarado por la entidad, no unas palabras
del objeto.

El principal manda: si ya es de NEG, el secundario no lo baja a `probable`.

El código aceptado va por **igualdad**, no por prefijo. En la fuente aparece
`43222900` (la clase entera, ruido) al lado de `43222903` (el código). Por
prefijo entrarían los dos.

## 3. La trampa de la columna, medida

La fuente escribe el prefijo de **dos formas** y no avisa:

- `codigo_principal_de_categoria` → `V1.72103300`
- `categorias_adicionales` → a veces `V1.72103300`, a veces `V172103300`

En la cosecha del 19-dic (ventana de 365 días, 4 modalidades): **16.135 filas con
punto y 507 sin punto**. Una consulta que busque un solo patrón ve el 3 % de las
filas y devuelve un número pequeño con toda la cara de ser correcto.

Por eso el reconocimiento ahora compara **dígitos**, no el literal, con un solo
comparador (`origenCodigoPorDigitos`) para los tres niveles y las dos columnas.
Antes había dos caminos para la misma decisión y ya habían divergido: la misma
familia se reconocía en una columna y no en la otra.

## 4. El tamaño del cajón, y el freno de léxico

### 4.1 Lo que pasaba sin freno (medido el 19-dic)

Ventana de 365 días, 4 modalidades, **territorio NEG**, **≥ $20 M**:

| | Procesos |
|---|---|
| Entran por `codigo_en_secundarios` | **2.052** |
| …con léxico NEG | 503 (24,5 %) |
| …con léxico telecom fuerte | 22 (1,1 %) |
| …**sin ninguno de los dos** | **1.533 (74,7 %)** |

Referencia: en esa misma cosecha y filtro el radar persiste 4.117 por código
principal. El cajón es **+50 % sobre la bandeja de hoy**, y tres cuartas partes
no traen una sola palabra del léxico.

Lo que el cajón trae de más grande son obras mayores donde `81101500`
(ingeniería civil) o `72101500` aparecen de secundario: una PTAR de
$164.393.302.737, comandos de policía de $53.100.000.000 y $40.000.000.000,
caracterización geológica de $99.498.031.350. Están muy por encima de lo que NEG
puede tomar, y entran porque la entidad listó ingeniería civil entre las
categorías del contrato.

### Lo que dejaría cada corte, si se quisiera más angosto

|  | Procesos |
|---|---|
| Tal como está | 2.052 |
| Solo si el secundario es familia del RUP | 1.949 |
| Solo por debajo del tope de NEG ($5.000 M) | 2.020 |
| **Solo si además el léxico NEG coincide** | **503** |
| Léxico NEG y por debajo del tope | 489 |
| Léxico (NEG o telecom fuerte) y por debajo del tope | 505 |

Limitar por monto casi no sirve: los gigantes son pocos. Lo que mueve la aguja
es **exigir también el léxico**, que baja el cajón 4 veces.

### 4.2 El freno puesto (decisión de Giovanny, 20-dic-2026)

Se exige **código secundario Y texto**. Medido el 20-dic, misma ventana y
filtros:

| | Procesos |
|---|---|
| Reconocidos por secundario (territorio, ≥ $20 M) | 2.052 |
| **Entran** (el texto de NEG coincide) | **497** |
| **Frenados** (el texto no habla) | **1.555 (75,8 %)** |

497 y no 503: la diferencia son los que tienen término del léxico pero un
**negativo** (`SOFTWARE`) les canceló la coincidencia. El freno usa `coincide`,
que ya respeta el veto.

### 4.3 Lo que el freno deja afuera, y que no es ruido

De los 1.555 frenados, **16 hablan telecom fuerte** (torre, antena,
telecomunicaciones, línea de vida). Leídos uno por uno, son el oficio de NEG:

- torre autosoportada de 35 m en un centro de control, $520.000.000
- mantenimiento de mástiles y/o antenas autosoportadas y riendadas, $600.000.000
- mantenimiento de la terminal y la **torre de control** de los aeropuertos de
  Magangué, Plato y Mompox
- instalación y certificación de **líneas de vida**, $365.444.061
- el propio caso de IDIGER, $472.816.570

El léxico de NEG son 43 términos de mantenimiento de **edificaciones**
(adecuaciones locativas, cubiertas, infraestructura física, mantenimiento de
sedes). **Telecom y trabajo en alturas son otro idioma**: un proceso de torres no
trae ninguno de esos 43 términos, por más que sea trabajo nuestro. Por eso el
freno, que resuelve el problema del volumen, se lleva por delante justo la
categoría que motivó el cambio.

Giovanny decidió el 20-dic-2026 admitir el segundo idioma. Lo que pasó con él
está en §4.4.

### 4.4 El segundo idioma, puesto (20-dic-2026)

El texto vale si coincide con el léxico de NEG **o** con uno de telecom y
alturas. Medido el 20-dic, misma ventana y filtros:

| | Procesos |
|---|---|
| Reconocidos por secundario (territorio, ≥ $20 M) | 2.052 |
| **Entran** | **504** |
| …por el léxico de NEG | 497 |
| …**solo** por telecom/alturas (lo que el freno anterior perdía) | **7** |
| Frenados | 1.548 (75,4 %) |

**504 y no 513.** Los 513 eran una proyección hecha con el léxico ancho de la
medición, que cuenta `TORRE` sola. El léxico de producción no la cuenta, a
propósito, y eso deja afuera 9 de los 16 que aquella marcaba.

De los 7 que entran solo por telecom, ninguno trae un negativo en el objeto: la
pregunta de si el veto debía aplicarse también a este idioma no tiene casos, así
que no se contestó con una suposición.

#### Lo que el léxico estricto deja afuera, y por qué

Los 9 frenados que la medición ancha marcaba como telecom dicen **`TORRE` y nada
más**. Son tres grupos:

| Objeto | Procesos | Por qué queda afuera |
|---|---|---|
| «los ascensores de la **Torre B**» | 2 | Es un edificio. Es el falso positivo que obligó a no poner `TORRE` suelta. |
| Mantenimiento de la terminal y la **torre de control** de aeropuertos (Magangué, Plato, Mompox) y un ascensor para la de Quibdó | 5 | Mantenimiento de terminal aérea. Discutible en los dos sentidos. |
| Mantenimiento de la **torre de alturas** de un centro agroindustrial | 2 | Torre de entrenamiento para trabajo en alturas. Discutible, y la más cercana al oficio. |

Agregar `TORRE CONTROL` traería los 5; agregar `TORRE ALTURAS`, los 2.

**Decidido el 20-dic-2026:** las dos quedan fuera. No es un olvido: quien quiera
agregarlas tiene que cambiar esa decisión.

### 4.5 Dónde quedó el límite con la obra de aeropuertos

No es «aeropuertos sí» o «aeropuertos no». El criterio (Giovanny, 20-dic-2026)
corta por el **tipo de trabajo**, no por la entidad:

| De la Aerocivil, es línea de NEG | No lo es |
|---|---|
| Torre de telecomunicaciones | Torre de control |
| Estación base de telecomunicaciones | Terminal aérea |
| Luces de obstrucción y balizaje | |
| Línea de vida vertical | |

### 4.6 Qué aportaron de verdad los términos del criterio de aeropuertos

Medido el 20-dic, misma ventana y filtros. El cajón pasa de **504 a 507**: **+3
procesos/año**. Los dos grupos aportan cosas muy distintas.

**(a) Estación base, luces de obstrucción, balizaje → +0.** No es que entren con
ruido: es que **no hay a qué entrarle**. Medido sobre el mismo campo que lee el
clasificador (`descripci_n_del_procedimiento`), en 365 días:

| Expresión | Todo el país | Territorio + 4 modalidades |
|---|---|---|
| `BALIZAJE` | **0** | 0 |
| «luces de obstrucción» | **0** | 0 |
| «luz de obstrucción» | **0** | 0 |
| «estación base» (adyacente) | 9 | **0** |

Los términos son correctos por criterio y quedan puestos, pero hoy son **inertes**.
Conviene decirlo para que nadie crea que el cambio hizo algo que no hizo.

**(b) Pararrayos y puesta a tierra → +3**, y son de tres clases distintas:

| Proceso | Término | Qué es | ¿Es lo que se buscaba? |
|---|---|---|---|
| Mantenimiento y actualización de los sistemas de energía eléctrica, protección y **puesta a tierra** de la Aerocivil, $350.000.000 | `PUESTA TIERRA` | Aerocivil, protección de estructura | **Sí** |
| Diagnóstico, diseño y documentación técnica para una implementación posterior (Min. Salud), $141.376.201 | `PUESTA TIERRA` | Consultoría de diseño eléctrico | No |
| Mantenimiento de una **planta eléctrica** marca Power Plus, $100.000.000 | `PARARRAYOS` | Eléctrica general | No |

O sea: **1 de 3 es el trabajo que el criterio apunta; los otros 2 son eléctrica
general.** Son los dos términos menos específicos de la lista y se comportan como
tales. Con n = 3 no da para concluir una tasa de ruido; sí para saber que estos
dos no discriminan como los de telecom.

> **Y lo que el criterio buscaba está, en buena parte, fuera de alcance.** Los
> procesos de la Aerocivil que dicen «adquirir y mantener los **sistemas de
> puesta a tierra y SIPRA de las estaciones**» —6 en la ventana, en territorio y
> sobre el piso— **no declaran ningún código secundario aceptado**, y esta regla
> solo mira procesos que sí lo declaran. Por más términos que se agreguen al
> léxico, no entran por acá. Si se los quiere, hace falta otra vía, no otra
> palabra.

Esto también explica por qué la clase `721021` («control de plagas») se mantuvo
DENTRO del radar en diciembre pese a ser fumigación: entraba por **17 contratos
de obra civil de la Aerocivil**, unos $9.900 millones, sin otro código por donde
entraran (medición en `limpieza-puerta-clases.md`; el cambio que la aplica
todavía no ha llegado a `main`). Las dos decisiones no se contradicen: la
frontera está en qué se construye, no en para quién.

Contados por contrato y no por fase: los 7 que entran son **4 contratos** (la
torre autosoportada de 35 m, los mástiles y antenas, las líneas de vida y el de
IDIGER); los 9 frenados son unos 7.

## 5. Los dos casos de control

**`43222903` de principal** (ventana, 4 modalidades): 6 procesos, 4 en
territorio, los 4 sobre el piso. Entran como `si`. Son torres de verdad:
«ADQUISICIÓN Y PUESTA EN FUNCIONAMIENTO DE TORRES DE COMUNICACIONES…» y «UNA
TORRE AUTOSOPORTADA CUADRADA DE 60 METROS». Dos quedaron fuera por territorio,
que es lo correcto.

**IDIGER `CO1.REQ.11452254`** (fase del 30-nov, el caso que abrió esto):
principal `72141100` —fuera de las familias—, secundarios
`43221700, 43222600, 43222900, 72103300`, $472.816.570, Bogotá.

**Entra como `probable` / `codigo_en_secundarios`**, y entra por el segundo
idioma: su objeto no trae ni uno de los 43 términos del léxico de NEG
—`MANTENIMIENTO` suelto no es término, e `INFRAESTRUCTURA` no aparece en el
texto—, pero sí `TELECOMUNICACIONES`. Las dos fases del contrato
(`CO1.REQ.11216558` y `CO1.REQ.11452254`) entran.

La prueba afirma las dos cosas a la vez a propósito: que no hay término de NEG y
que sí hay uno de telecom. Si alguien agregara `MANTENIMIENTO` al léxico de NEG,
la primera afirmación caería y habría que volver a mirar por qué este caso
entra.

Lo rescata el `72103300`, no el `43222900`. Hay una prueba que lo fija: le quita
el `72103300` y deja el resto, y tiene que volver a no entrar. Sin ella, una
comparación por prefijo de clase pasaría el caso por la razón equivocada.

## 6. El léxico de telecom y alturas

Veintiséis términos, en `src/types/sigp/vocabularioNeg.ts`. **Es un juicio, no una
medición**: `TERMINOS_NEG` salió de frecuencias y lift sobre contratos ganados;
éstos los escribió una persona mirando los procesos que el freno dejaba afuera.
Por eso va en su propia constante.

| Grupo | Términos |
|---|---|
| Telecom, inequívocas solas | `TELECOMUNICACIONES`, `TELECOMUNICACION`, `ANTENA`, `ANTENAS`, `MASTIL`, `MASTILES` |
| Tipo de estructura (la palabra ya dice torre) | `AUTOSOPORTADA(S)`, `AUTOSOPORTADO(S)`, `RIENDADA(S)`, `ARRIOSTRADA(S)` |
| Torre, solo acompañada | `TORRE TELECOMUNICACIONES`, `TORRES TELECOMUNICACIONES`, `TORRE COMUNICACIONES`, `TORRES COMUNICACIONES` |
| Estación base | `ESTACION BASE`, `ESTACIONES BASE` |
| Señalización aérea | `LUCES OBSTRUCCION`, `BALIZAJE` |
| Protección eléctrica de la estructura | `PARARRAYOS`, `PUESTA TIERRA` |
| Trabajo en alturas | `LINEA VIDA`, `LINEAS VIDA` |

**`TORRE` sola no está**, y es la decisión que más carga: una torre es un
edificio tan a menudo como una estructura. Las palabras de tipo de estructura van
sueltas y no pegadas a «torre» porque así vienen en la fuente — «MÁSTILES Y/O
ANTENAS (AUTOSOPORTADAS, RIENDADAS…)» no dice «torre» en ninguna parte.

La coincidencia usa el **mismo tokenizador** que el léxico de NEG, que compara
tokens completos y bigramas. De ahí sale gratis el límite de palabra: «Torre B»
no puede coincidir con nada. Hay una prueba que fija la lista exacta y que afirma
que `TORRE` y `TORRES` no están.

### 6.1 Dos formas que el tokenizador obliga a escribir distinto

Descarta las palabras de menos de 4 letras, así que un compuesto con una palabra
corta no se puede expresar tal cual:

- **`PUESTA TIERRA`**, no `PUESTA A TIERRA`: la «A» cae y el bigrama que se forma
  es ése. De paso cubre «sistema de puesta a tierra» sin término aparte.
- **`LUZ OBSTRUCCION` no existe y no se puede añadir**: `LUZ` tiene tres letras,
  así que el bigrama nunca se forma. Ponerlo sería un término que miente —
  estaría en la lista sin poder coincidir jamás. El plural `LUCES OBSTRUCCION`
  sí funciona.

`OBSTRUCCION` sola tampoco entra: en obra pública habla de alcantarillado tapado
mucho más seguido que de señalización aérea.

## 7. Lo que NO se tocó

La familia 43 sigue cerrada. La clase `4322` sigue cerrada. `72141100` y la
clase `7214` siguen fuera. `43222600` sigue fuera. Lo único que entró de la
familia 43 es el código `43222903`, exacto.
