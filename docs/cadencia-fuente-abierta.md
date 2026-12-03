# ¿El conjunto se llena de madrugada o a lo largo del día?

*Medido el 14-nov-2026 desde las 14:50 de Bogotá. **La serie horaria está en
curso**: este documento trae lo retrospectivo, que ya decide bastante, y queda
abierto para el resultado de las 26 muestras.*

*Fuente: PORTAL DE DATOS ABIERTOS - SECOPII (dataset `p6dx-8zbt`, datos.gov.co).*

---

## Lo que esta pregunta sí es, y lo que no

No se toca el retraso de dos días de la fuente. Eso es *cuándo la entidad
publica* contra *cuándo la fila aparece en el conjunto*. Esto otro es el tramo
siguiente: **entre que la fila aparece y nosotros la vemos**, que es lo único
que nuestras dos corridas pueden mover.

---

## 1 · «Filas nuevas por franja» no es observable, y por qué importa

Primero medí si la pregunta se podía responder con los datos mismos. **No se
puede, y la razón decide el método.**

Las **9.487.636** filas del conjunto tienen:

| campo del sistema | valores distintos | valor |
|---|---|---|
| `:created_at` | **1** | `2026-11-13T14:37:51.088Z` |
| `:updated_at` | **1** | `2026-11-13T14:37:51.088Z` |

Un solo `:created_at` para nueve millones y medio de filas significa que el
conjunto **no se va agregando: se borra y se reinserta completo** en cada
refresco. Y que los dos campos sean el **mismo instante** lo confirma — ninguna
fila ha sido tocada después de nacer, porque todas nacieron en el mismo
momento.

Consecuencia dura: **no existe historia de inserción por fila.** «Cuántas filas
nuevas entraron entre las 10 y las 11» no es una pregunta que el conjunto pueda
responder, ni hoy ni nunca, porque el refresco siguiente borra la evidencia del
anterior. Esto ya estaba medido en `secopConsulta.ts` —*«las 29.354 filas del
filtro tienen el MISMO `:updated_at`; el dataset se republica completo»*— y es
la razón de que la marca incremental del radar sea
`fecha_de_publicacion_del` y no `:updated_at`.

Lo único observable es si el **contenido cambia entre dos miradas**. De ahí que
el muestreo compare snapshots en vez de contar inserciones.

## 2 · El conjunto declara su propia frecuencia: «Diaria»

En los metadatos del propio publicador (Colombia Compra Eficiente), campo
`Información de Datos`:

> **«Frecuencia de Actualización»: «Diaria»**

Es la declaración del dueño del dato, no una medición. Vale como punto de
partida y como algo que contrastar: si la serie horaria mostrara dos refrescos
al día, la declaración estaría desactualizada; si muestra uno, coincide.

## 3 · Y acá está lo que no cuadra — dos marcas de tiempo que se contradicen

| marca | valor | en Bogotá |
|---|---|---|
| `rowsUpdatedAt` (metadatos del conjunto) | `1794635647` | **14-nov 00:54:07** |
| `:created_at` / `:updated_at` (las 9,5 M de filas) | `2026-11-13T14:37:51Z` | **13-nov 09:37:51** |

**Quince horas de diferencia, y apuntan a dos historias distintas.**

- Si la que manda es `rowsUpdatedAt`, el refresco fue **de madrugada** (00:54) y
  encaja con la ventana de carga de 00:34–02:29 que medí en los otros seis
  conjuntos. Nuestras corridas de 06:30 y 14:00 estarían bien puestas.
- Si la que manda es el timestamp de las filas, el último reemplazo completo
  ocurrió **a las 09:37 de la mañana** del 13 de noviembre. Eso es **media
  mañana, no madrugada** — y entonces la corrida de 06:30 llega *antes* de la
  carga del día y la de 14:00 la recoge con horas de atraso.

La segunda lectura tiene un apoyo incómodo: **el refresco de las 00:54 de hoy
no cambió el timestamp de ninguna fila.** Si cada refresco borra y reinserta,
el de esta madrugada tendría que haber puesto `:created_at` de hoy en los nueve
millones de filas, y no lo hizo. Caben dos explicaciones y no puedo elegir entre
ellas con una sola mirada:

1. el evento de las 00:54 **no tocó las filas** (fue de metadatos, o un refresco
   que no encontró nada que cambiar), y la última carga real de datos sigue
   siendo la del 13 a las 09:37;
2. Socrata preservó los timestamps en una operación que no reemplazó filas.

**No pre-concluyo.** Una medición que no distingue entre «cargan de madrugada» y
«cargan a media mañana» es precisamente la que hay que hacer, y es la que está
corriendo.

> Esto además pone en duda algo que yo daba por bueno: la ventana de carga de
> **00:34–02:29** salió de la *hora de carga declarada* de seis conjuntos, no de
> observar cuándo cambia el contenido de este. Son dos cosas distintas y las
> traté como una.

## 4 · El muestreo que está corriendo

`_datos/cadencia-p6dx/muestrea.py` (fuera del repo — `_datos/` está
gitignoreado). **26 muestras, una por hora**, tres peticiones cada una, cada
muestra escrita al archivo en el momento para que la serie sirva aunque el
proceso se caiga a la mitad.

Qué registra cada hora, y por qué cada cosa:

| medida | para qué |
|---|---|
| `rowsUpdatedAt` de los metadatos | la marca de refresco del publicador: **cuándo** dice que cargó |
| `count(1)` total + `max(:updated_at)` | si el conteo o el timestamp se mueven a mediodía, **entró algo a mediodía** |
| histograma por `fecha_de_publicacion_del` de 7 días, **dentro del filtro del radar** | lo único que nos importa de verdad: si aparecen procesos **útiles** durante la jornada |

El tercero es el que decide la pregunta práctica. Que el conteo global de nueve
millones de filas se mueva no dice nada sobre si tenemos trabajo nuevo que ver;
que el histograma del territorio y nuestras modalidades gane filas a las 11 de
la mañana, sí.

**Primera muestra, 14-nov 14:56 Bogotá** (línea base):

```
filas=9.487.636 | refresco declarado=2026-11-14 00:54:07 | radar 7 días=458
por día: 12-nov 33 · 11-nov 157 · 10-nov 131 · 09-nov 136 · 08-nov 1
```

Son 78 peticiones repartidas en un día sobre la fuente **expresamente
autorizada**. El tope duro de 12 por corrida es del portal transaccional, no de
acá.

## 4-bis · Sin tarea programada: la decisión, y los dos comandos que la reemplazan

**El muestreo vive mientras viva la sesión.** Si el equipo se reinicia, se
corta. Se evaluó dejarlo como **tarea programada de Windows** para que
sobreviviera al reinicio, y **se descartó por decisión expresa** (14-nov-2026):

> Dejar algo instalado permanentemente en el equipo es exactamente la categoría
> de cosa que nadie recuerda. Este mes se cerraron dos: la llave olvidada desde
> julio y el clon huérfano de 50 MB en un scratchpad. Las dos empezaron siendo
> algo que alguien dejó puesto «mientras tanto». Un muestreo de 26 horas no
> justifica abrir esa puerta.

Lo que reemplaza a la tarea programada: **si se pierde una noche, se repite una
noche.** Y la serie no se corrompe al relanzarla — cada muestra se escribe al
momento, el archivo se continúa, y el análisis conserva **una sola muestra por
hora** (un relanzamiento accidental no duplica nada; el índice `n` del script
se reinicia en 0 y el análisis lo ignora a propósito).

**1 · Ver si sigue vivo.** Imprime la última muestra y hace cuántos minutos se
escribió. **Más de 70 minutos = se cayó.**

```powershell
cd "C:\apps\APLICACION SST\wt-cronograma\_datos\cadencia-p6dx"; Get-Content muestras.txt -Tail 1; "--- hace $([int]((Get-Date) - (Get-Item muestras.txt).LastWriteTime).TotalMinutes) min que escribio (mas de 70 = se cayo)"
```

**2 · Relanzarlo si se cortó.** Continúa en el mismo archivo. **La ventana tiene
que quedar abierta** — es la contrapartida de no instalar nada.

```powershell
cd "C:\apps\APLICACION SST\wt-cronograma"; $env:PYTHONIOENCODING="utf-8"; python -I _datos\cadencia-p6dx\muestrea.py
```

Correr el primero antes del segundo: si el muestreo está vivo, relanzar solo
agrega una segunda muestra por hora que el análisis descarta. No rompe nada,
pero tampoco aporta.

**3 · Leer la serie en cualquier momento**, completa o a medias:

```powershell
cd "C:\apps\APLICACION SST\wt-cronograma\_datos\cadencia-p6dx"; python -I analiza.py
```

## 5 · Qué se decide con cada resultado, escrito antes de verlo

Para no interpretar la serie a favor de lo que convenga:

| forma de la serie | conclusión | qué hacer |
|---|---|---|
| El histograma del radar **no se mueve** en todo el día y solo salta una vez, de madrugada | **carga diaria nocturna** | **nada.** Las dos corridas están bien y correr más seguido no gana una sola hora |
| Salta una vez, pero **a media mañana** (la lectura del 09:37) | carga diaria, **mal alineada con nuestro horario** | mover la corrida de la mañana a después de la carga. No hace falta correr más seguido: hace falta correr **después** |
| Gana filas **en varias franjas** del día | carga incremental | decidir cada cuánto, y ahí sí el intervalo se vuelve una pregunta con número |

**Y la medición no dice nada sobre el retraso de dos días.** Si el conjunto
cargara cada quince minutos, la fila del proceso publicado hoy seguiría
apareciendo pasado mañana. Lo que esto puede ganar son **horas dentro del día en
que la fila ya existe** — valioso en mínima cuantía, donde el plazo es de cuatro
días, e irrelevante para el retraso de origen.

## 6 · De paso: no hay canal privilegiado, y eso ya está medido

Los servicios comerciales de alertas leen `datos.gov.co`, la misma fuente que
nosotros. Uno declara revisar cada 15 minutos y otro dos veces al día — y ese
contraste es información útil por sí mismo: **si alguno tuviera un canal más
rápido, no necesitaría sondear.** Que el más agresivo sondee cada quince minutos
es la conducta de quien no tiene empuje del lado del servidor, igual que
nosotros.

No lo verifiqué contra sus sistemas y no hace falta para lo de acá: coincide con
lo medido en `docs/terminos-secop-acceso-automatizado.md` —no hay API ni
suscripción documentada— y es una de las preguntas de la consulta a la mesa de
servicio de Colombia Compra que está lista para enviar.

Lo que sí deja esto claro: **la frecuencia con que sondeamos es la única palanca
que tenemos de este lado**, y por eso vale medir dónde está el techo antes de
mover el horario.

## 7 · La serie va a tener huecos, y el análisis los declara en vez de taparlos

Sin tarea programada, la serie se corta cuando se corta la sesión. Eso no es un
problema **si el análisis dice dónde faltan horas**. El riesgo no es el hueco:
es leerlo como si no estuviera.

La forma incorrecta es tentadora: dividir el cambio total del tramo entre las
horas del tramo y hablar de «filas nuevas por hora». Eso **inventa una cadencia
que nadie midió** — reparte sobre horas sin dato un cambio que pudo ocurrir
entero en un minuto. Es el mismo error que la ventana 00:34–02:29 de §3, pero
peor: ahí confundí una etiqueta con un hecho; acá sería fabricar el hecho.

`_datos/cadencia-p6dx/analiza.py` se escribió con cinco reglas duras:

| regla | por qué |
|---|---|
| El índice `n` del muestreo **se ignora** | un relanzamiento lo reinicia en 0; el orden y las distancias salen del timestamp UTC |
| Los huecos **se listan** con hora y cantidad, antes que cualquier conclusión | la cobertura es el primer dato, no una nota al pie |
| Cada cambio se atribuye a una **ventana con su ancho en horas**, nunca a una franja que el dato no resuelve | un cambio visto entre las 02:00 y las 06:00 no es «un cambio a las 04:00» |
| Una muestra con peticiones fallidas (campos en `None`) cuenta como **hueco, no como cero** | un conteo nulo leído como 0 sería una caída de nueve millones de filas que no ocurrió |
| **No se calcula ninguna tasa por hora.** Ni una | es la única forma de no promediar sobre el agujero sin darse cuenta |

Y una consecuencia que el script dice en voz alta: si la ventana de cambio queda
**a caballo** entre la madrugada y la jornada, imprime *«la franja NO queda
resuelta»* en lugar de elegir. Un hueco que se tragó la carga del día no
responde la pregunta de ese día — ahí la salida honesta es **repetir una
noche**, no concluir con lo que alcanzó.

Verificado contra una serie sintética con tres horas faltantes, una muestra
fallida y el salto de carga cayendo dentro del hueco: declaró los 4 huecos (los
3 ausentes + la fallida), reportó el cambio como *ventana de 5 h · a caballo ·
franja no resuelta*, y no imprimió una sola tasa por hora. Con la serie real de
hoy, sin huecos, reconoció además la muestra repetida del arranque.

---

## Resultado de la serie horaria

### ⛔ MEDICIÓN ARCHIVADA el 2 de diciembre de 2026 — no se relanza

**Decidido por el usuario. No es un pendiente: está cerrada.** Queda escrito acá
con su razón para que no vuelva como pendiente fantasma dentro de tres semanas,
que es lo que le pasa a toda medición que se abandona sin acta.

**Qué pasó mecánicamente:** el muestreo de fondo murió con código de salida 4.
La serie horaria nunca se completó y quedó a medias, con unos 18 días de atraso
respecto de hoy. Nada de lo recogido alcanza para responder la pregunta del
título.

**Por qué no se relanza —y esta es la parte que importa—** no es que fuera
difícil: es que **la pregunta pesa menos que la de al lado.** Saber si el
conjunto se llena de una vez al amanecer o progresivamente a lo largo del día
solo afinaría *a qué hora* conviene correr la ingesta, sobre un dato que de
todos modos llega con días de retraso. La serie diaria de **tamaño**
(`docs/tamano-dataset-serie-diaria.md`) responde algo más importante con el
mismo esfuerzo: **si el conjunto está perdiendo filas.** Esa sí cambia
decisiones de arquitectura — tiene umbral escrito y desbloquea o no el modo
descubrimiento del raspador.

**Lo que esto NO dice:** no dice que la contradicción del §3 —las dos marcas de
tiempo que se contradicen— quedara resuelta. Sigue sin resolver. Dice que no
vamos a gastar un muestreo horario en resolverla.

**Si alguna vez se reabre**, el aparato está escrito y no hay que rediseñarlo:
§4-bis tiene los comandos, §5 tiene qué se decide con cada resultado escrito
antes de verlo, y §7 tiene el tratamiento de huecos. Lo que haría falta es una
razón nueva, y hoy no la hay.
