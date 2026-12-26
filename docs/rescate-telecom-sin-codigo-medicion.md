# Rescate telecom/alturas sin código — medición

Medición de solo lectura sobre datos públicos de SECOP II (datos.gov.co, dataset `p6dx-8zbt`), tomada el 2026-12-26. No cambia el clasificador, el léxico ni ninguna regla. Script: `scripts/sigp/rescate-telecom.pozo.ts` (config: `vitest.rescate-telecom.config.ts`).

## 1. La pregunta

Hoy el texto solo rescata un proceso cuando además hay un código de NEG declarado como secundario (`secundario !== null && (coincide || telecom.coincide)`), o cuando el proceso no tiene código y coincide el léxico ancho. Es un freno puesto a propósito (`docs/escape-telecom-secundarios.md`). Su consecuencia es que el oficio telecom/alturas que no declara un código aceptado no lo pesca nada.

**¿Qué pasaría si el léxico telecom/alturas (26 términos, nunca los 43 del léxico ancho) pudiera rescatar sin código, al cajón `probable`?**

## 2. Respuesta corta

- Entrarían **62 procesos / 45 contratos al año**. Leídos uno por uno: **10 señal, 4 dudosos, 31 ruido**.
- **6 de los 45 contratos el radar ya los ve** por otra fase. Netos nuevos: **39 contratos, de ellos 5 señal, 3 dudosos, 31 ruido**.
- Los 5 netos de señal entran por **puesta a tierra / pararrayos (3)** y **líneas de vida (2)**. **Ninguno entra por los términos de telecom o de estructuras**, que en cambio aportan los 31 de ruido.
- Los seis procesos de Aerocivil Noroccidente **sí** entran. Las tres fases de Nororiente **no**: su texto no coincide con ningún término.

## 3. Método y por qué

**Parámetros**, los de las mediciones anteriores: ventana de 365 días sobre `coalesce(fecha_de_publicacion_del, fecha_de_recepcion_de)`; las 4 `MODALIDADES_INGESTA`; territorio `DEPARTAMENTOS_INGESTA`; piso `PISO_PRESUPUESTO_COP` ($20 M).

**Se cosecha todo el universo y se filtra en cliente.** El tokenizador compara palabras y bigramas tras descartar las cortas; ningún `like` reproduce eso. Se trajeron 45.255 filas (desde el 2025-12-20, para poder reconciliar con una ventana anterior), verificadas contra `count(*)`, paginando con `:id` como desempate porque un proceso ocupa varias filas. La ventana de 365 días tiene **45.040 procesos / 35.420 contratos**; hoy 6.445 dan `si`, 555 `probable` y 38.040 `no`.

**Se usa el clasificador real.** Cada fila pasa por `ingerirSecop()`. Lo único hipotético es el filtro que se aplica después: veredicto `no`, no bajo el piso, y `coincideTelecomAlturas` sobre `descripci_n_del_procedimiento`. El script comprueba que ningún rescatado tenga un secundario aceptado (comparando dígitos con `origenCodigoPorDigitos`): 0 excepciones.

**El piso se aplica con `bajoElPiso`, no con `>=`.** Un proceso sin valor declarado entra al radar, así que aquí también entra. En el rescate telecom no hay ninguno; en el contraste ancho hay 2.

**Unidades.** *Proceso* = `id_del_proceso`. *Contrato* = NIT de la entidad + `referencia_del_proceso` cortada en el primer « (». Sufijos como `H2` y `H2A` no se cortan, así que «contratos» es una cota superior. El presupuesto por contrato es el máximo entre fases, no la suma.

**Ya visible.** Un contrato se marca así cuando otra fase suya, en la misma ventana, hoy da `si` o `probable`. El radar persiste por proceso, así que rescatar la fase que falta agregaría un documento, no una oportunidad nueva. Por eso se reportan las dos cifras.

**Lectura señal / dudoso / ruido.** Es un juicio de lectura sobre los objetos de los 45 contratos, no un criterio del radar. Está escrita contrato por contrato, con su motivo, en la tabla `LECTURA` del script para que se pueda discutir. No es una lectura ciega: antes de hacerla ya conocía la clasificación de la medición anterior.

## 4. Tamaño del rescate

| Lectura | Procesos | Contratos | Presupuesto por contrato | Netos nuevos |
|---|---:|---:|---:|---:|
| Señal | 14 | 10 | $2.890 M | 5 |
| Dudoso | 8 | 4 | $2.065 M | 3 |
| Ruido | 40 | 31 | $6.197 M | 31 |
| **Total** | **62** | **45** | **$11.151 M** | **39** |

Otros 8 procesos coinciden pero quedan bajo el piso. No hay ninguno sin fecha.

**«Sin código» es, en la práctica, «sin código aceptado».** Los 62 tienen código principal, fuera de familia. En toda la ventana solo 8 procesos vienen `UNSPECIFIED` y ninguno coincide con el léxico telecom. El rescate no está pescando lo que SECOP todavía no clasificó: está pasando por encima de un código que la entidad sí puso.

**Carga.** Unos 62 documentos al año (algo más de uno por semana), alrededor de un 0,9 % sobre los 7.000 `si` + `probable` de la ventana.

### Señal (10 contratos)

| Entidad | Objeto | Presupuesto | Término | ¿Ya visible? |
|---|---|---:|---|---|
| Aerocivil `26001246 H2` | puesta a tierra y SIPRA, Noroccidente | $200 M | PUESTA TIERRA | no |
| Aerocivil `26001246 H2A` | la misma, sufijo H2A | $200 M | PUESTA TIERRA | no |
| Fuerza Aeroespacial | transformadores, pararrayos, redes y tableros | $130 M | PARARRAYOS | no |
| Ministerio de las Culturas | anclajes y líneas de vida | $82 M | LINEAS VIDA | no |
| Caja de Retiro FF.MM. | certificación de anclajes y líneas de vida | $69 M | LINEAS VIDA | no |
| Aerocivil `26001159 H3` | torre autosoportada de 35 m | $520 M | AUTOSOPORTADA | sí |
| Aerocivil `26001384 H3` | torres autosoportadas y estructuras metálicas | $500 M | AUTOSOPORTADAS | sí |
| IDIGER | torres de telecomunicaciones con líneas de vida | $473 M | TELECOMUNICACIONES, TORRES…, LINEAS VIDA | sí |
| Jardín Botánico | línea de vida del Tropicario | $365 M | LINEA VIDA | sí |
| Aerocivil `26001439 H3` | energía, protección y puesta a tierra | $350 M | PUESTA TIERRA | sí |

Con `H2` y `H2A` contados como una sola contratación, los netos nuevos de señal son 4.

### Dudoso (4 contratos)

| Entidad | Objeto | Presupuesto | Por qué es dudoso |
|---|---|---:|---|
| Comando Gaula | red de datos, cableado estructurado y Wi-Fi de un edificio | $272 M | ¿es telecom de NEG o tecnología de la información? |
| Dirección General Marítima (ya visible) | infraestructura tecnológica, cableado y eléctrica de soporte | $1.298 M | mezcla y tamaño |
| Comando General FF.MM. | lotes: equipo para UPS y mantenimiento de cableado estructurado | $450 M | misma duda del cableado, mezclada con suministro |
| Gobernación de Cundinamarca | equipos de protección y rescate para alturas en torres | $45 M | se compra el equipo, no el trabajo |

### Ruido (31 contratos), con ejemplos

- **SENA (13):** materiales, televisores, bonos de alimentación, mantenimiento de vehículos. Coinciden porque el centro se llama «de Electricidad, Electrónica y **Telecomunicaciones**».
- **Antenas, radios y servicio satelital** (Fuerzas Militares, Policía, INPEC, alcaldías): son compras.
- **Municipio de Ubaté (2):** mejoramiento de vías en un sector llamado «La **Antena**».
- **DANE (2):** redes sociales y firma digital; «Servicios de **telecomunicaciones**» es el rubro presupuestal escrito en el objeto.
- **Otros:** sistema RFID de Hacienda (antenas lectoras), conos de viento con **mástil**, internet de un hospital, repuestos ofimáticos.

4 de los 62 procesos tienen además un negativo del léxico ancho; la vía telecom hoy no aplica negativos.

## 5. Qué términos hacen el rescate

Un contrato con dos términos cuenta en ambas filas. Los términos que no aparecen aportan 0.

| Término | Procesos | Contratos | Solo por ese término | Señal / dudoso / ruido |
|---|---:|---:|---:|---|
| TELECOMUNICACIONES | 27 | 23 | 21 | 1 / 4 / 18 |
| ANTENAS | 13 | 8 | 8 | 0 / 0 / 8 |
| ANTENA | 7 | 3 | 3 | 0 / 0 / 3 |
| PUESTA TIERRA | 7 | 3 | 3 | 3 / 0 / 0 |
| LINEAS VIDA | 3 | 3 | 2 | 3 / 0 / 0 |
| TORRES TELECOMUNICACIONES | 2 | 2 | 0 | 1 / 1 / 0 |
| PARARRAYOS | 1 | 1 | 1 | 1 / 0 / 0 |
| LINEA VIDA | 1 | 1 | 1 | 1 / 0 / 0 |
| AUTOSOPORTADA | 1 | 1 | 1 | 1 / 0 / 0 |
| AUTOSOPORTADAS | 1 | 1 | 1 | 1 / 0 / 0 |
| MASTIL | 1 | 1 | 1 | 0 / 0 / 1 |
| TELECOMUNICACION | 1 | 1 | 1 | 0 / 0 / 1 |

Agrupado por clase de término (contratos):

| Clase | Contratos | Señal / dudoso / ruido | Netos nuevos de señal |
|---|---:|---|---:|
| Telecom y estructuras | 37 | 2 / 4 / 31 | 0 |
| Protección eléctrica (PARARRAYOS, PUESTA TIERRA) | 4 | 4 / 0 / 0 | 3 |
| Alturas | 3 | 3 / 0 / 0 | 2 |
| Alturas + telecom | 1 | 1 / 0 / 0 | 0 |

**Qué significa «acotado».** En volumen el rescate **no** es de eléctrica general: 37 de los 45 contratos entran solo por palabras de telecom o estructuras. En utilidad sí lo es en buena parte: lo nuevo y bueno llega por protección eléctrica y por alturas. Los ocho contratos que traen algún término de esas dos clases son los ocho de señal, y contienen los cinco netos nuevos. Ese recorte se observa **después** de leer estos mismos datos y la muestra es de un año; sirve para orientar, no como prueba de que se sostenga.

## 6. Los casos con nombre

**Aerocivil Noroccidente: confirmado, los seis entran.** `CO1.REQ.10479748`, `10509570`, `10524701` (`26001246 H2`) y `10652307`, `10741318`, `10773472` (`26001246 H2A`), $200 M cada uno, principal 39121600 o 39121621, ningún secundario aceptado. Entran por `PUESTA TIERRA`.

**Nororiente: desmentido, ninguna de las tres entra.** `CO1.REQ.11186715`, `11232946` y `11406975` (`26001491 H3`, $510 M). El objeto dice «sistemas SPT y SIPRA», sin escribir «puesta a tierra», y ninguna de las dos siglas es un término. Las dos primeras declaran además el secundario aceptado `72103300`: su problema **no es el código, es el término**. La tercera no declara secundarios, así que necesita ambas cosas. `SPT` no puede ser término porque el tokenizador descarta las palabras de menos de 4 letras; `SIPRA` sí podría (medición `medicion-sipra-spt.md`, en la rama `medicion/sipra-spt`, sin mergear). Este rescate por sí solo no toca ese caso.

## 7. Contraste con el léxico ancho

La misma puerta abierta para `TERMINOS_NEG` (43, con sus negativos):

| Vía | Procesos | Contratos |
|---|---:|---:|
| Léxico ancho | 1.519 | 1.118 |
| — solo ancho | 1.512 | 1.113 |
| Telecom/alturas | 62 | 45 |
| — solo telecom | 55 | 40 |
| Ambos | 7 | 5 |

El ancho abre una puerta **unas 25 veces más grande** en contratos, y lo que la llena son palabras sueltas: `INFRAESTRUCTURA` (585 procesos), `ADECUACION` (410), `OBRAS` (309). Sin un código que las respalde, traen vías, ferretería y vigilancia. Los 1.113 no se leyeron aquí.

### Reconciliación con la medición anterior

`lever-por-entidad-medicion.md` (rama `medicion/lever-entidad`, sin mergear, corrida del 2026-12-20) reportó 1.101 contratos solo del léxico ancho y 45 por la vía telecom.

- **Telecom: se reproduce exacto** (62 procesos, 45 contratos; 40 solo telecom; 5 en ambos).
- **Ancho: 1.113 contra 1.101 (+12).** Se descompone así:
  - **2** por el piso: esa medición exige `precio_base >= $20 M` y esta usa `bajoElPiso`, que deja pasar los 2 procesos sin valor. Se comprobó corriendo su script hoy (sin modificarlo): da 1.111, y la diferencia son exactamente `CO1.REQ.9974086` y `CO1.REQ.10434704`.
  - **10** por la fecha de la corrida: su mismo script pasó de 1.101 el día 20 a 1.111 el 26. Unos **3** son ventana corrida seis días (recortando la de hoy a la de entonces, el ancho baja de 1.113 a 1.110) y los otros **7**, datos que cambiaron o llegaron tarde, porque SECOP republica el dataset. No se identificó qué cambio explica cada uno.

En la lectura de la vía telecom esa medición contó 10 señal, 3 dudosos y 32 ruido. Aquí son 10, 4 y 31: la diferencia es el contrato de UPS y cableado estructurado del Comando General, que se marcó dudoso.

## 8. Lo dudoso y los límites

1. **La lectura es un juicio de una sola pasada, no ciega.** Los 4 dudosos están arriba con su razón.
2. **¿Cableado estructurado es telecom de NEG?** De esa respuesta dependen 3 de los 4 dudosos.
3. **Eléctrica general.** El contrato de la Fuerza Aeroespacial es sobre todo transformadores y tableros; se contó como señal.
4. **Territorio = sede de la entidad.** Aerocivil y las Fuerzas Militares figuran en Bogotá aunque ejecuten fuera.
5. **`H2` y `H2A`** se cuentan como dos contratos.
6. **Muestra pequeña.** Los netos de señal son 5: cualquier porcentaje sobre ellos es frágil.
7. **Cifra anual, no bandeja de hoy.** Ninguno de los 62 tiene cierre posterior al día de la medición; la cifra es lo que habría pasado por la bandeja en un año. No se simuló la exclusión de los que nacen vencidos (depende del día de cada corrida).
8. **Lo que no se midió:** otras modalidades, otros departamentos, y qué pasaría agregando términos.

**No se decide aquí** si se abre la puerta, ni con qué términos.

## 9. Cómo se reproduce

```
npx vitest run --config vitest.rescate-telecom.config.ts
```

Con `RESCATE_SALIDA=<carpeta>` vuelca además el informe y los JSON. Tarda cerca de un minuto y no escribe nada en Firestore. El dataset cambia a diario: las cifras se mueven, y los contratos nuevos salen como «sin leer».
