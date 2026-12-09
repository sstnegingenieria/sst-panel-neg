# Lecciones de medición — las reglas que nos costaron algo

*Abierto el 2 de diciembre de 2026. **No existía**: las lecciones estaban
dispersas en los documentos donde se ganaron, y una lección que vive solo dentro
del informe de su propio caso no se aplica al caso siguiente.*

Cada entrada dice **la regla**, **qué costó o dónde se ganó**, y **dónde vive el
caso**. No se agrega nada que no tenga las tres cosas: un documento de lecciones
que acumula buenas intenciones deja de leerse.

---

## 1 · Ningún filtro `>=` sobre una columna de fecha

**La regla.** Para medir completitud o cobertura, se trae todo y los nulos se
cuentan aparte. Nunca se filtra por fecha.

**Qué costó.** Un `>=` sobre `fecha_de_publicacion_del` excluye en silencio las
filas que no tienen fecha —**2.971 de 203.662, el 1,46 %**— y las presenta como
si no existieran. Así se «perdió» un proceso de Transmilenio que estaba ahí.

**Por qué es traicionera.** El error no produce un número raro: produce un
número **creíble y más alarmante que la verdad**. Nadie lo revisa porque confirma
el miedo.

→ `docs/completitud-dataset-abierto.md`

---

## 2 · Una prueba corrida antes de su plazo no da un resultado débil: da un resultado falso

**La regla.** Si una medición depende de que haya transcurrido un plazo, correrla
antes no es «un dato con menos confianza». Es un dato que apunta en la dirección
equivocada con la fuerza de un hallazgo.

**Dónde se ganó.** En el forense del dataset abierto: una ausencia medida antes
de que el conjunto tuviera tiempo de cargarla se lee como pérdida.

→ `docs/completitud-dataset-abierto.md` §2

---

## 3 · Registrar algo como «ausencia» antes de que su plazo se cumpla produce un dato falso en dirección alarmante

*Aportada por el usuario el 2-dic-2026. Es la **hermana** de la #2, y la
distinción entre las dos es el punto.*

**La regla.** La #2 habla de **cuándo corres la prueba**. Esta habla de **cómo
registras el resultado**. No basta con elegir bien la fecha de la medición: el
resultado intermedio hay que anotarlo con la etiqueta correcta. «Ausente» y
«todavía no exigible» son dos estados distintos, y escribir el segundo con el
nombre del primero convierte una observación neutra en evidencia de un problema
que no existe.

**Dónde se ganó, y el número exacto.** El 14-nov-2026 se registraron **7
procesos como «ausentes»** del conjunto abierto. Para **cinco de los siete no
había transcurrido ni un día hábil** desde su publicación. Esos cinco nunca
pudieron sostener la hipótesis de pérdida: no eran ausencias, eran plazos sin
correr. Cuando el plazo se cumplió con creces —18 días después— **los siete
estaban**, todos.

**Y el detalle que la hace útil:** el protocolo **no estaba mal**. Fijaba la
corrida de verificación para el 18-nov, que era la fecha correcta. El error fue
**el nombre del casillero** en el registro intermedio. Un protocolo correcto no
protege de una etiqueta equivocada.

→ `docs/completitud-dataset-abierto.md` §7.3

---

## 4 · Una sola observación no distingue una carga parcial fallida de un cambio de alcance

**La regla.** Cuando la fuente se **borra y se reinserta completa** en cada
refresco, no hay historial por fila: una carga que falló a medias y una fuente
que decidió traer menos **se ven idénticas**. Hace falta una serie, y un
criterio de cuántas observaciones decide.

**Dónde se ganó.** El encogimiento del 2-dic-2026: −341.848 filas (−3,62 %) con
señales simultáneas de las dos causas, y ninguna conclusión posible del primer
punto.

→ `docs/tamano-dataset-serie-diaria.md` §1

---

## 5 · El umbral se escribe antes de ver los números

**La regla.** Un umbral fijado después de mirar los datos no es un umbral: es una
justificación de la decisión que ya se tomó. Se escribe por adelantado, con
cifras y denominadores, y se deja cumplir o no cumplir.

**Dónde se ganó.** Es más viejo que el radar: `docs/cadencia-fuente-abierta.md`
§5 ya tenía «qué se decide con cada resultado, escrito antes de verlo». Se
aplicó otra vez en el umbral que gobierna el modo descubrimiento del raspador.

→ `docs/tamano-dataset-serie-diaria.md` §4-bis

---

## 6 · El intervalo, no el punto medio

**La regla.** Cuando el dato permite acotar algo entre un mínimo y un máximo pero
no fijarlo, se reporta **el intervalo**. El punto medio no es un resumen: es un
número inventado con apariencia de medición.

**Dónde se ganó.** La latencia de los siete procesos: entre 0 y 12 días hábiles
para cinco, entre 1 y 13 para dos. El promedio habría sido una cifra limpia y
falsa.

→ `docs/completitud-dataset-abierto.md` §7.2

---

## 7 · El denominador va escrito al lado del porcentaje

**La regla.** Siempre, sin excepción, incluso cuando es obvio. Un porcentaje
suelto no se puede auditar ni comparar con el de la semana siguiente, y los
denominadores cambian sin avisar cuando la fuente cambia de tamaño.

**Dónde se ganó.** Toda la medición de identidad: las tasas de colisión tienen
denominadores distintos entre sí (133.244, 148.858, 150.025…) porque cada llave
produce un número distinto de grupos. Sin el denominador al lado, las columnas
parecen comparables y no lo son.

→ `docs/llave-identidad-licitaciones.md`

---

## 8 · Si una medición tiene dos tasas que apuntan en direcciones opuestas, medir una sola produce una respuesta perfecta y equivocada

**La regla.** Antes de celebrar una métrica, preguntarse cuál es su error
complementario, y medirlo con el mismo rigor.

**Dónde se ganó, y es el caso más limpio que tenemos.** La llave que incluía la
fecha y hora de publicación dio **cero colisiones exactas** — el número que se
ve perfecto en un informe. Su tasa de partición era **18,17 % de los
portafolios y 39,64 % de las filas**: cuatro de cada diez filas separadas de su
propio proceso. Una sola de las dos tasas habría recomendado la peor llave de
las cuatro.

→ `docs/llave-identidad-licitaciones.md` §2 y §5.c

---

## 9 · Un campo visible no es un campo comparable

**La regla.** Para cruzar dos fuentes, no alcanza con que las dos publiquen el
campo. La pregunta es si el **valor** coincide. Un campo visible cuyo valor
difiere entre canales no empareja nunca: garantiza el duplicado que se quería
evitar.

**Dónde se ganó.** La fecha de publicación del portal (`11/11/2026 9:00 PM`) y
la del conjunto abierto (`2026-11-11T20:21:01.354`) para el **mismo** proceso:
instantes distintos, no un problema de formato ni de zona horaria. Y el camino
corto que lo encontró: contrastar un solo caso conocido campo por campo, en vez
de razonar sobre qué «debería» traer cada canal.

→ `docs/llave-identidad-licitaciones.md` §6

---

## 10 · Un número sin forma de recalcularlo se vuelve folclore del proyecto en tres semanas

**La regla.** Toda cifra que sostiene una decisión va con el script que la
produce, versionado. No una tabla pegada a mano en un documento.

**Dónde se ganó.** Aportada por el usuario. Se aplica en los censos del radar:
`scripts/sigp/censo-tamano-dataset.mjs`,
`scripts/sigp/medir-llave-identidad.mjs` y
`scripts/sigp/censo-identidad-radar.mjs` reproducen cada tabla de sus
documentos. Y sirvió el mismo día en que se escribió: al reproducir las tablas
con el script apareció que dos bloques se habían medido con una normalización
que el propio documento descartaba.

---

## 11 · Nunca un cero silencioso

**La regla.** «No hay nada» y «no pude mirar» se ven idénticos en una pantalla
que solo muestra filas. La falla se declara sola, con el tamaño del hueco, y el
panel deriva la frase del dato y no de una constante escrita a mano.

**Dónde se ganó.** Es la misma asimetría de la #1, aplicada a la interfaz en vez
de a la consulta.

→ el diseño del bloque R, `docs/diseno-raspador-enriquecimiento.md` §9 (paso E0)

---

## 12 · Un archivo exportado tiene horizonte, y su horizonte parece un comportamiento

**La regla.** La cola abierta de cualquier registro vivo —las filas que todavía
no tenían desenlace cuando se tomó la foto— se ve **idéntica** a un abandono.
Para distinguirlas no basta leer el archivo: hay que **fecharlo** y comparar esa
fecha con el plazo de cada fila. Si la fila cierra después de la foto, su
ausencia de desenlace no es un dato sobre nadie.

**Dónde se ganó.** Al medir cuántos procesos del registro del área llegaron a
`manifestada` y nunca alcanzaron `presentada`. Salían 16, con
**$6.827.421.821,64** de presupuesto agregado, y el número estaba listo para
ser el argumento de una entrega. Los archivos se recibieron el **21-ago-2026**;
los cierres de las 16 van del **24-ago al 11-sep**. Las dieciséis cerraban
después de la foto: ninguna podía tener desenlace anotado. El corte que separa
«resuelto» de «sin resolver» dentro de la hoja no era una conducta, era la fecha
del archivo.

Es la hermana de la #2 y de la #3, con el plazo corrido de sitio: allá el plazo
era el de una prueba y el de un trámite; acá es el del propio registro.

→ `docs/lo-que-el-registro-no-sabe.md`
