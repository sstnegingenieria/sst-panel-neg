# Serie diaria del tamaño del conjunto abierto

*Abierta el 2 de diciembre de 2026, a raíz del encogimiento detectado ese día.
Mide una sola cosa, todos los días: **cuántas filas tiene `p6dx-8zbt`**, total y
por modalidad, con la fecha pegada a cada número.*

Script: `scripts/sigp/censo-tamano-dataset.mjs`.
Datos: `docs/datos/tamano-dataset.json` (una entrada por observación).

---

## 1 · Por qué una serie y no una medición

**El conjunto se borra y se reinserta completo en cada refresco.** No hay
historial por fila: no se le puede preguntar al dataset «qué tenías ayer». La
única forma de ver si encoge es fotografiarlo todos los días y comparar las
fotos.

Y de ahí sale la trampa que gobierna la lectura de esta serie:

> **Una carga parcial fallida se ve EXACTAMENTE IGUAL que un cambio de alcance
> de la fuente.** Una sola observación no distingue entre las dos.

Criterio acordado: **si en tres días no se recupera, es real.** El reporte del
script lo aplica solo y lo dice con esas palabras — mientras falten
observaciones, imprime «Todavía NO concluyente: faltan N observación(es)».

La serie **tolera huecos**: si falta un día, el reporte lo NOMBRA
(`⚠ faltan N día(s) entre X y Y`) en vez de promediar sobre el agujero.

---

## 2 · La línea base: 09 de noviembre de 2026

No viene de esta serie — viene de un censo por `group by` sobre la colección
completa que quedó escrito **dentro del código**, en el bloque de comentario de
`MODALIDAD_SECOP` (`src/utils/sigp/secopMapeo.ts:811-830`). Ese es su valor: es
una medición fechada que nadie retocó después.

**Total 09-nov-2026: 9.447.161 filas en 17 modalidades.**

---

## 3 · La observación del 02 de diciembre de 2026

| | 09-nov-2026 | 02-dic-2026 |
|---|---:|---:|
| **total de filas** | 9.447.161 | **9.105.313** |
| modalidades distintas | 17 | 17 |
| universo del radar (filas) | *no medido* | 203.662 |
| universo del radar (portafolios) | *no medido* | 150.329 |

**Δ total: −341.848 filas (−3,62 %).**

El universo del radar (territorio NEG × las cuatro modalidades de ingesta) **no
tiene línea base**: el censo del 09-nov se hizo sobre la colección entera, no
sobre el universo. Los dos números de arriba son el primer punto de esa serie,
no una comparación. Decirlo importa: un «Δ del universo» calculado contra nada
sería inventado.

### Desglose por modalidad

| modalidad | 09-nov-2026 | 02-dic-2026 | Δ | Δ % |
|---|---:|---:|---:|---:|
| Contratación directa | 4.237.176 | 4.216.647 | −20.529 | −0,5 % |
| Contratación régimen especial | 3.727.856 | 3.782.909 | **+55.053** | +1,5 % |
| Mínima cuantía **←ingesta** | 433.767 | 390.915 | −42.852 | −9,9 % |
| Selección Abreviada de Menor Cuantía **←ingesta** | 235.373 | 207.473 | −27.900 | −11,9 % |
| Selección abreviada subasta inversa | 213.442 | 97.380 | −116.062 | −54,4 % |
| Solicitud de información a los Proveedores | 175.128 | 176.595 | **+1.467** | +0,8 % |
| Contratación régimen especial (con ofertas) **←ingesta** | 138.280 | 54.800 | −83.480 | **−60,4 %** |
| Contratación Directa (con ofertas) | 123.826 | 86.551 | −37.275 | −30,1 % |
| Licitación pública | 63.723 | 28.005 | −35.718 | −56,1 % |
| Concurso de méritos abierto | 43.852 | 36.893 | −6.959 | −15,9 % |
| Licitación pública Obra Publica | 32.045 | 18.181 | −13.864 | −43,3 % |
| Licitación Pública Acuerdo Marco de Precios | 11.249 | 260 | −10.989 | **−97,7 %** |
| Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes **←ingesta** | 4.817 | 2.407 | −2.410 | −50,0 % |
| Subasta de prueba | 4.791 | 4.814 | **+23** | +0,5 % |
| Enajenación de bienes con subasta | 926 | 808 | −118 | −12,7 % |
| Enajenación de bienes con sobre cerrado | 855 | 620 | −235 | −27,5 % |
| Concurso de méritos con precalificación | 55 | 55 | 0 | 0,0 % |
| **TOTAL** | **9.447.161** | **9.105.313** | **−341.848** | **−3,62 %** |

---

## 4 · Lo que el desglose dice, y lo que NO dice todavía

**Lo que dice, y es el dato nuevo:** la caída **no es uniforme y no es pequeña
en las modalidades chicas.** 14 de 17 modalidades bajaron; cinco perdieron más
del 40 % de su volumen, una el 97,7 %. El total solo cae 3,62 % porque las dos
modalidades gigantes —que juntas son el 88 % de la masa— no se movieron
(contratación directa −0,5 %, régimen especial **+1,5 %**).

**Las cuatro modalidades que el radar ingiere bajaron todas**, y dos de ellas a
la mitad o menos. Si esto se confirma, el radar está mirando una fuente que
dejó de traer parte de lo que traía.

**Lo que NO dice:** cuál de las dos causas es.

- **Contra la hipótesis de carga parcial truncada:** una carga que se corta a
  mitad debería perder más o menos el mismo porcentaje en todas partes. Acá hay
  tres modalidades que **crecieron** y una que quedó en **exactamente 55**, el
  mismo número. Eso no es un truncamiento.
- **A favor de una reclasificación:** `Contratación régimen especial` crece
  +55.053 mientras `(con ofertas)` pierde −83.480. El par crecer/caer entre dos
  etiquetas que nombran lo mismo con un matiz es la forma que tendría una
  reclasificación masiva.
- **Pero la reclasificación no explica el agregado:** sumadas las 17, faltan
  341.848 filas. Reetiquetar mueve filas de una casilla a otra; no las borra.

O sea: hay señales de las dos cosas a la vez, y **ninguna conclusión se puede
sacar de una sola observación** — que es exactamente lo que dice la trampa del
§1. Esta es la observación #1.

---

## 4-bis · EL UMBRAL, escrito por adelantado

Esto está acá para que **no se decida a criterio posterior**. Un umbral fijado
después de ver los números no es un umbral: es una justificación. Los de abajo
quedan escritos el 2-dic-2026, con la serie en **una** observación y sin saber
qué va a pasar.

Las cifras de referencia, con su denominador:

- **línea base del total**: 9.447.161 filas (09-nov-2026, `secopMapeo.ts:811`).
- **línea base de las cuatro modalidades de ingesta**: 433.767 + 235.373 +
  4.817 + 138.280 = **812.237**. Hoy suman **655.595 = 80,7 %** de esa base.
- hoy el total está en **96,38 %** de la base.

### U1 · «La fuente perdió» — y entonces el modo descubrimiento se diseña

Se cumple cuando **tres observaciones consecutivas, sin huecos de fecha entre
ellas**, satisfacen las dos condiciones a la vez:

1. **total < 9.352.689** (99 % de la línea base), y
2. **suma de las cuatro modalidades de ingesta < 771.625** (95 % de su base).

Cumplido U1, la pérdida **deja de ser hipótesis** y pasa lo siguiente, en este
orden: (a) se anota en este documento con las tres fechas y los tres números;
(b) **se habilita el diseño del modo descubrimiento** del raspador —hasta
entonces explícitamente no se diseña, y la medición que lo sostendría ya está
hecha y guardada en `docs/llave-identidad-licitaciones.md`—; (c) el radar
declara en pantalla que su fuente está podada, por el mismo criterio de «nunca
un cero silencioso».

**Las dos condiciones, no una.** El total solo baja 3,62 % porque las dos
modalidades gigantes pesan el 88 %: un umbral puesto únicamente sobre el total
se dormiría mientras la parte que al radar le importa se vacía.

### U2 · «Era una carga parcial» — y entonces no pasa nada

Se cumple cuando **cualquier** observación posterior trae **total ≥ 9.352.689**.
Se anota el episodio con sus fechas, se cierra, y el modo descubrimiento sigue
sin diseñarse. Un episodio aislado no mueve una decisión de arquitectura.

### U3 · «Sigue cayendo» — aviso inmediato, sin esperar los tres días

Se cumple cuando una observación trae **total < 95 % de la observación anterior**
(con las dos fechas consecutivas). Eso ya no es un episodio, es una caída en
curso: **se avisa el mismo día**, sin esperar a U1. La regla de los tres días
existe para no alarmar por un episodio, no para dejar correr un desplome.

### Lo que NINGUNO de los tres resuelve

Que haya habido **reclasificación** entre etiquetas (§4) es compatible con U1,
con U2 y con U3, porque reetiquetar mueve filas de casilla y el umbral mira
totales. Si U1 se cumple, la pregunta «cuánto de la pérdida fue reclasificación»
sigue abierta y **necesita otra medición**, no esta serie.

---

## 5 · Cómo se vuelve a correr

Una vez al día. No necesita credenciales: lee el dataset público por HTTP
anónimo y **no toca Firebase** (el encabezado del script lo declara:
`CUENTA: ninguna`).

```powershell
node scripts/sigp/censo-tamano-dataset.mjs --serie docs/datos/tamano-dataset.json --reportar
```

- Añade la observación de hoy y rechaza duplicar una fecha ya registrada
  (`--rehacer` para reemplazarla).
- `--reportar` imprime la serie completa con Δ vs la anterior, **nombra los
  huecos** y aplica la regla de los tres días.
- La fecha de cada observación es la **fecha local de Bogotá**, no UTC. Esto
  importa: a las 19:00 de Bogotá el ISO en UTC ya dice mañana, y una serie
  diaria con la fecha corrida pierde el día. El primer intento quedó fechado
  2026-12-03 por ese motivo y se rehizo.

### Una advertencia sobre el script

El script **copia** `MODALIDADES_INGESTA` y el territorio NEG desde
`src/utils/sigp/secopConsulta.ts` y `semaforo.ts`. Si allá cambian y acá no, la
serie deja de ser comparable **en silencio**. Está anotado en el propio archivo.

---

## 6 · Lo que esta serie no mide

- **No mide latencia.** Para cuánto tarda un proceso en aparecer está
  `docs/completitud-dataset-abierto.md`.
- **No mide qué filas se fueron.** El conjunto se reinserta completo: no hay
  forma de preguntar «cuáles faltan» comparando dos fotos de conteos. Para eso
  habría que guardar las llaves de cada día, que es otra tarea y otro costo.
- **No mide el universo del radar contra una base histórica**, porque esa base
  no existe (§3). Desde hoy sí la hay.
