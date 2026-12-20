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
| Cualquiera de los tres en una categoría **secundaria** | | `probable`, señal `codigo_en_secundarios` |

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

## 4. El tamaño del cajón nuevo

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

**Esto no está decidido.** La regla construida es la de arriba —secundario
basta—, porque es la que se pidió. Si el criterio es no inundar la bandeja, la
regla tal como está no lo cumple y la decisión es de gerencia, no del código.

## 5. Los dos casos de control

**`43222903` de principal** (ventana, 4 modalidades): 6 procesos, 4 en
territorio, los 4 sobre el piso. Entran como `si`. Son torres de verdad:
«ADQUISICIÓN Y PUESTA EN FUNCIONAMIENTO DE TORRES DE COMUNICACIONES…» y «UNA
TORRE AUTOSOPORTADA CUADRADA DE 60 METROS». Dos quedaron fuera por territorio,
que es lo correcto.

**IDIGER `CO1.REQ.11452254`** (fase del 30-nov, el caso que abrió esto):
principal `72141100` —fuera de las familias—, secundarios
`43221700, 43222600, 43222900, 72103300`, $472.816.570, Bogotá. Hoy el radar lo
descarta. Con el cambio entra como **`probable` / `codigo_en_secundarios`**.

Lo rescata el `72103300`, no el `43222900`. Hay una prueba que lo fija: le quita
el `72103300` y deja el resto, y tiene que volver a no entrar. Sin ella, una
comparación por prefijo de clase pasaría el caso por la razón equivocada.

## 6. Lo que NO se tocó

La familia 43 sigue cerrada. La clase `4322` sigue cerrada. `72141100` y la
clase `7214` siguen fuera. `43222600` sigue fuera. Lo único que entró de la
familia 43 es el código `43222903`, exacto.
