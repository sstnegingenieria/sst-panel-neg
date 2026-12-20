# Lever por entidad de confianza — medición del escape por texto

Medición de solo lectura. No cambia el clasificador, el léxico ni ninguna regla: dimensiona un posible «lever por entidad» antes de decidir si vale la pena construirlo. Script: `scripts/sigp/lever-entidad.pozo.ts` (config: `vitest.lever.config.ts`). Corrida del 20-dic-2026. Complementa a `docs/escape-telecom-secundarios.md` (que mide el escape por código secundario) y a `docs/areas-de-interes-secop.md`.

## 1. Qué se midió y por qué así

**La pregunta.** Hoy el radar descarta un proceso cuando su código principal está fuera de familia y ningún código secundario es de NEG (señal `codigo_fuera_de_familia`, veredicto `no`). Algunos de esos procesos hablan en su TEXTO el idioma de NEG. El caso que lo motivó: seis procesos de la Aerocivil («adquirir y mantener los sistemas de puesta a tierra y SIPRA de las estaciones aeronáuticas y aeropuertos de la regional Noroccidente») que quedan fuera. La pregunta es cuántos son, qué entidades los concentran y qué serían.

**Definición del escape** (sin reimplementar nada: es la señal del clasificador más las dos funciones de léxico del repo):

- el proceso está en el territorio de `DEPARTAMENTOS_INGESTA` (Bogotá, Cundinamarca, Boyacá, Antioquia), se mide por el departamento de la ENTIDAD, que es lo que lee el radar;
- `precio_base` ≥ `PISO_PRESUPUESTO_COP` ($20 M);
- `senal_previa ?? senal === 'codigo_fuera_de_familia'` según `ingerirSecop` (esto ya implica «sin secundario aceptado con texto»; la corrida lo verifica aparte y da 0 excepciones);
- y su objeto coincide con `coincideVocabulario` (`TERMINOS_NEG`, con `NEGATIVOS_NEG`) **o** con `coincideTelecomAlturas` (`TERMINOS_TELECOM_ALTURAS`).

**Parámetros.** Ventana de 365 días sobre `coalesce(fecha_de_publicacion_del, fecha_de_recepcion_de)` (la misma expresión que usa la ingesta, `EXPR_FECHA_VENTANA`); las 4 `MODALIDADES_INGESTA`; léxico NEG `v1.1` (43 términos, negativo `SOFTWARE`); léxico telecom/alturas de 26 términos. Campo de texto: `descripci_n_del_procedimiento`, el que lee el clasificador (`CAMPO_SECOP.objeto`).

**Por qué se cosechó TODO el territorio y no por texto.** La instrucción pedía cosechar por `like` sobre el texto y filtrar en cliente. Se descartó por una razón medible: el léxico de NEG incluye unigramas genéricos (`OBRAS`, `ADECUACION`, `INFRAESTRUCTURA`, `MANTENIMIENTOS`, `EDIFICIO`…) y el tokenizador además forma bigramas de palabras significativas separadas por palabras funcionales o cortas. No existe una cláusula `like` que reproduzca eso sin quedarse corta o sin traer casi todo. Como el universo completo cabe en una cosecha (**44.691 filas**: territorio × 4 modalidades × ventana), se trajo entero, paginado de a 10.000 y **verificado contra `count(*)`** (la prueba falla si se trunca), y todo el filtrado de texto se hizo en cliente con las funciones reales. Consecuencia: la cobertura por texto deja de ser un límite de la medición. Los límites reales son otros (sección 6).

**Trampas respetadas.**

1. *Prefijo del código*: nunca se compara el literal. El rescate por secundario usa `origenEnSecundarios`/`categoriasSecundarias` (dígitos), y como el escape parte de la señal del clasificador, la columna de secundarios no se consulta por patrón en ninguna parte.
2. *Fases vs contratos*: la referencia se corta en el primer `" ("` y el contrato se define como `NIT de la entidad + referencia cortada`. Los conteos van en ambas unidades. El presupuesto «por contrato» toma el **máximo** entre las fases de un mismo contrato, no la suma (cada fase repite el valor; sumarlas lo multiplica). Límite del corte: una versión corregida del mismo contrato sale como referencia distinta (`26001246 H2` y `26001246 H2A`), así que en algunos casos «contratos» sobrecuenta; se nota donde importa.
3. *Comodines SoQL*: la única cláusula de texto es ninguna; el territorio y las modalidades salen de `clausulaIn` (ya escapada). Se imprimen controles por modalidad y por departamento (todos > 0, ver el informe) y un control cruzado de territorio cliente vs. servidor (44.691 de 44.691).
4. *Campo*: `descripci_n_del_procedimiento`, no `nombre_del_procedimiento`.
5. *Tipos*: el pozo no entra al `tsc` del proyecto; se revisó aparte con `tsc --noEmit` apuntando al archivo (sin errores).

## 2. El universo del escape

| | Procesos (fases/ids) | Contratos | Presupuesto por contrato |
|---|---:|---:|---:|
| Universo de la medición (territorio × 4 modalidades × 365 d) | 44.688 | 35.134 | — |
| …de ellos sobre el piso de $20 M | 35.055 | — | — |
| …de ellos que el radar ya persiste (`si`/`probable`) | 5.873 | — | — |
| **Escape: `codigo_fuera_de_familia` ∧ ≥$20 M ∧ texto NEG o telecom/alturas** | **1.554** | **1.146** | $1,06 billones |
| — por léxico NEG | 1.499 | 1.106 | |
| — por léxico telecom/alturas | 62 | 45 | |
| — solo NEG | 1.492 | 1.101 | |
| — solo telecom/alturas | 55 | 40 | |
| — ambos | 7 | 5 | |

(El presupuesto total lo infla un puñado de obras: 16 contratos pasan de $5.000 M; la Empresa de Desarrollo Urbano de Medellín sola suma $532 mil M en 11 contratos.)

Lectura que importa: **el escape son dos poblaciones distintas**.

- **La población NEG (1.101 contratos solo-NEG) es en su mayoría obra civil y suministro genérico de municipios.** Los términos que la traen son los unigramas genéricos: `INFRAESTRUCTURA` 580 procesos, `ADECUACION` 406, `OBRAS` 301. Por código principal domina 7214 (vías y obra civil: 197 procesos), 8111 (servicios informáticos y de apoyo: 96), 7212 (construcción: 73), 7818 (mantenimiento de vehículos: 71) y 8010/8011 (gestión y servicios de personal: 108). Por tamaño, de los 1.101 contratos 693 están bajo $100 M, 303 entre $100 y $600 M y 105 sobre $600 M. Es un léxico hecho para decir «esto parece mantenimiento de edificaciones» cuando YA hay un código que lo respalda; sin ese código, las palabras sueltas arrastran vías terciarias, ferretería, vehículos y acueductos. **No se leyeron uno por uno los 1.101**; sí se leyeron los objetos de las diez entidades de arriba (sección 3) y los de un recorte eléctrico (abajo).
- **La población telecom/alturas (45 contratos) es pequeña y su señal real es más pequeña todavía** (sección 4).

Recorte eléctrico/alturas dentro de lo solo-NEG, con una lente de lectura mía (regex sobre el objeto: `ELECTRIC`, `ALUMBRADO`, `LUMINARIA`, `FIBRA OPTICA`, `CABLEADO`, `SUBESTAC`, `ALTURAS`; **no es un léxico del repo**): 73 contratos. La mayoría es suministro de materiales eléctricos y ferretería para mantenimiento de alcaldías ($20-50 M), que no es el oficio. Los que sí parecen trabajo de obra o servicio eléctrico: mantenimiento y ampliación de alumbrado público (Santa María $109 M, Sora $41 M, Socotá $150 M), renovación de dos subestaciones del Centro Internacional Tequendama (Caja de Retiro, $1.360 M), sistema eléctrico del muelle de guardacostas de San Andrés (DIMAR, $1.750 M), fibra óptica del municipio de Envigado ($143 M). Son pocos, y están dispersos en entidades distintas: no los junta ningún lever por entidad.

## 3. Agrupación por entidad

Agrupadas por `nit_entidad` (viene en el dataset; no se buscó aparte). 400 NIT distintos en el escape. Primeros 10 por contratos (empates por procesos):

| # | Entidad (NIT) | Contratos | Procesos | Presupuesto (contratos) | Qué trae (ejemplos) |
|---|---|---:|---:|---:|---|
| 1 | SENA (899999034) — agrega varios centros y regionales | 34 | 36 | $3.001 M | ferretería y materiales para mantenimiento de centros; materiales de formación del área de Telecomunicaciones |
| 2 | Alcaldía de Suesca (899999430) | 13 | 31 | $2.250 M | afirmado y mejoramiento de vías |
| 3 | Distrito de Bogotá, NIT 899999061 — agrega Secretaría de Hacienda, Defensoría del Espacio Público, alcaldías locales, etc. | 13 | 19 | $2.954 M | vigilancia de bienes inmuebles; extinción de incendios del datacenter; RFID |
| 4 | Municipio de Anapoima (890680097) | 13 | 17 | $916 M | apoyo logístico y hospedaje; bioseguridad y materiales de construcción |
| 5 | Municipio de Apulo (890680236) | 13 | 15 | $949 M | recebo para vías terciarias; ferretería y reparaciones locativas |
| 6 | Municipio de Peque (890982301) | 13 | 15 | $1.249 M | acueducto y redes sanitarias; combustible para maquinaria de vías |
| 7 | Empresa de Desarrollo Urbano de Medellín (800223337) | 11 | 11 | $532.500 M | mantenimiento y renovación de una institución educativa (obra de $3.803 M) |
| 8 | Municipio de Zaragoza (890981150) | 10 | 16 | $1.390 M | cubierta de caseta comunal; mantenimiento de una PTAR |
| 9 | Departamento de Antioquia (890900286) | 10 | 12 | $11.533 M | sistema de radiocomunicaciones y georreferenciación ($1.750 M); convenio de obra |
| 10 | E.S.E. Bellosalud (800174995) / INVIAS (800215807), empatadas | 10 / 10 | 10 / 10 | $5.307 M / $1.535 M | encargo fiduciario / obras de señalización vial |

Tres lecturas:

1. **No hay concentración.** Los 10 primeros NIT suman 140 de los 1.146 contratos (12 %); 158 entidades aparecen con un solo contrato y solo 149 con tres o más. Un lever por entidad sobre el escape NEG tendría que abrir cientos de entidades para cubrirlo, y las que más pesan son municipios con obra civil menor.
2. **La concentración que existe es de SENA y del Distrito, y es artificial**: el NIT agrupa unidades distintas (SENA: centros de Bogotá, Cazucá, Antioquia, Boyacá…; Bogotá: Hacienda, Defensoría, alcaldías locales de Usaquén, Chapinero, Teusaquillo, Suba, Puente Aranda, Rafael Uribe…). Se dejó la agrupación por NIT porque es lo que trae el dato, y se listan las variantes en el informe (`NITs del escape con más de un nombre`). Un lever «por entidad» tendría que decidir si la entidad es el NIT o la unidad ejecutora; con el NIT del SENA se estaría aprobando a todo el SENA. Marcado como dudoso (sección 7).
3. Los nombres de una misma entidad no varían solo por escritura sino por sufijos sucios del origen (`ANAPOIMA/`, `ANTIOQUIA//`, `SUESCA +`, `ENVIGADO*`, `INPEC+`, `CEET **`). Agrupar por NIT las une; agrupar por nombre normalizado produce 435 nombres para 400 NIT.

El detalle completo (3 ejemplos por cada una de las 25 primeras y el volcado de los 1.554 procesos con objeto, presupuesto, código y términos) se imprime con el script (`LEVER_SALIDA=<carpeta>` lo escribe además a `lever-informe.txt` y `lever-escape.json`).

## 4. Set candidato: Aerocivil y las entidades con señal real

**Aerocivil** aparece con un solo nombre (`AEROCIVIL`, NIT 899999059) en todo el universo; no hay variantes de escritura que agrupar. En el universo son 950 procesos / 497 contratos; 519 procesos tienen veredicto `no` por código y 404 ya entran como `si` por familia.

Si se rescataran como `probable` los de Aerocivil que coinciden con alguno de los dos léxicos: **15 procesos, 9 contratos por referencia (8 si `26001246 H2` y `H2A` se cuentan como uno), $4.703 M por contrato**. Leídos los objetos:

| Veredicto de lectura | Procesos | Referencias | Qué son | Presupuesto |
|---|---:|---:|---|---|
| **Señal** (telecom / eléctrica / alturas de NEG) | 9 | 5 | Puesta a tierra y SIPRA de estaciones y aeropuertos, regional Noroccidente (`26001246 H2`/`H2A`, 6 procesos, **los seis del caso original**); mantenimiento y actualización de energía, protección y puesta a tierra, regional Occidente (`26001439 H3`); torre autosoportada de 35 m en el centro de control (`26001159 H3`); mantenimiento de estructuras metálicas de la TWR y torres autosoportadas en Cartagena, Barranquilla, Riohacha, Kennedy (`26001384 H3`) | $200 M, $350 M, $520 M, $500 M |
| **Dudoso** | 5 | 3 | Suministro, instalación, mejoramiento y mantenimiento de luces de pista y ayudas visuales, regional Oriente (3 procesos, `26001324 H2`, $750 M); mantenimiento de infraestructura física lado tierra del aeropuerto de Tolú (`26001212 H4`, $600 M); mantenimiento de instalaciones del centro de control de San Andrés (`26001341 H4`, $1.500 M) | |
| **Ruido** | 1 | 1 | Suministro de elementos utilitarios para adecuar espacios de trabajo del nivel central (`26001372 H2`, $83 M; entra por `ADECUACION`) | |

Por qué «dudoso» y no se decide: las luces de pista son suministro e instalación eléctrica aeronáutica (¿oficio de NEG o de un proveedor de ayudas visuales?); Tolú y San Andrés son mantenimiento de edificación/obra civil, de $600 M y $1.500 M, es decir en o sobre el tope del perfil de los contratos que NEG ha ganado ($600 M).

**Un caso que el léxico NO pesca y que es hermano de los seis.** `26001491 H3` («mantenimiento preventivo y correctivo a los sistemas SPT y SIPRA de los aeropuertos y estaciones de la regional Nororiente», $510 M, 3 procesos) está en `codigo_fuera_de_familia` y **no coincide con ninguno de los dos léxicos**: `SPT` y `SIPRA` no son términos de ninguno. Su objeto es del mismo tipo que el caso original, y como no entra en el escape medido, ningún lever «por entidad ∧ léxico» lo recuperaría. Su gemelo `26001312 H3` (regional Norte) ya entra como `si` por familia porque la entidad le puso un código de NEG. Es evidencia de que, para esta entidad, el límite no es el lever sino el léxico.

**Las demás entidades con señal real en el léxico telecom/alturas** (el escape telecom completo son 45 contratos / 62 procesos; leídos, 10 contratos / 14 procesos son señal, 3 / 5 dudosos y 32 / 43 ruido):

| Entidad | Contratos | Objeto | Presupuesto | Lectura |
|---|---:|---|---:|---|
| Aerocivil | 5 refs | ver arriba | | señal |
| IDIGER (800154275) | 1 | adquisición, montaje y mantenimiento de torres de telecomunicaciones de redes de monitoreo, con líneas de vida (el caso patrón de la medición de telecom) | $473 M | señal |
| Jardín Botánico José Celestino Mutis | 1 | instalación, mantenimiento y certificación del sistema de línea de vida del Tropicario | $365 M | señal (alturas) |
| Ministerio de las Culturas | 1 | anclajes y líneas de vida para trabajo en alturas, Centro Nacional de las Artes | $82 M | señal (alturas) |
| Caja de Retiro de las FF.MM. | 1 | inspección, mantenimiento y certificación de puntos de anclaje, líneas de vida, escaleras y andamios | $69 M | señal (alturas) |
| Fuerza Aeroespacial Colombiana | 1 | mantenimiento de transformadores, pararrayos, redes y tableros eléctricos de una base aérea | $130 M | señal (eléctrica) |
| Gobernación de Cundinamarca (Transformación Digital) | 1 | EPP y rescate para trabajo en alturas **en torres de telecomunicaciones** | $45 M | dudoso: es suministro de equipos de protección, no el trabajo |
| Comando Gaula (COGAM) | 1 (3 procesos) | red de datos, cableado estructurado, Wi-Fi y equipos activos de telecomunicaciones de un edificio | $272 M | dudoso: telecom de edificio, ¿es de NEG? |
| Dirección General Marítima | 1 | infraestructura tecnológica y de telecomunicaciones, cableado estructurado, infraestructura eléctrica de soporte | $1.298 M | dudoso: tamaño y mezcla |

Ruido evidente del léxico telecom (32 contratos, 43 procesos): SENA (13 contratos: materiales de formación, vehículos, bonos de alimentación, televisores; entran porque el nombre del centro dice «Telecomunicaciones»), el municipio de Ubaté (2: vías que pasan por un sector llamado «La Antena»), suministros de antenas y equipos satelitales de Fuerzas Militares, Policía, INPEC y alcaldías (antenas Starlink, radios), RFID de la Secretaría de Hacienda, firmas digitales del DANE, servicios de internet de un hospital, conos de viento con mástil. El léxico telecom, evaluado sin la guarda del código secundario que lo acompaña en la vía actual, deja de ser específico: dice «antena» y también compra antenas.

## 5. Qué se decide con esto (y qué no)

No se decide el alcance. Lo que dicen los números:

- Un lever **«entidad ∧ léxico NEG»** es, en volumen, el escape de 1.100 contratos al año de obra civil y suministro genérico, repartidos en 400 entidades y sin concentración. No tiene la forma de un lever por entidad.
- Un lever **«entidad ∧ léxico telecom/alturas»** es del orden de **10 contratos al año con señal real** (más 3 dudosos) en 45 candidatos, de los cuales la mitad es Aerocivil. Sería un cajón chico y razonablemente limpio **si** la lista de entidades es corta y elegida a mano; con todas las entidades el ruido (32 de 45) es más que la señal.
- Para Aerocivil en particular: 9 procesos / 5 referencias de señal por año por el léxico; más el caso `SPT/SIPRA` que el léxico no ve. Si la apuesta es «confiar en Aerocivil», el lever que lo captura bien no es un cruce con el léxico actual sino ampliar el léxico (SPT, SIPRA) o abrir la entidad completa (519 procesos `no` al año, la mayor parte fuera del oficio: no medido aquí).

## 6. Límites de la medición

1. **Cobertura de la cosecha.** Es completa respecto de lo que el feed devuelve para territorio × 4 modalidades × ventana (44.691 filas igualan a `count(*)`). No cubre: procesos sin ninguna fecha (79 filas en territorio × modalidades, fuera de la ventana por construcción); otras modalidades (la contratación directa, licitación pública, concurso de méritos no son del radar); otros departamentos.
2. **Territorio = departamento de la entidad, no del lugar de la obra.** Aerocivil, el SENA nacional, las Fuerzas Militares y la Dirección General Marítima registran su sede (Bogotá) y ejecutan en todo el país: dos de los procesos de Aerocivil son en San Andrés y Tolú, y la torre y las estructuras en Cartagena, Barranquilla, Riohacha. El filtro de territorio de la medición es el mismo del radar, pero para estas entidades no dice dónde se trabaja.
3. **El léxico se aplica sin el código que lo respalda.** Fue derivado y validado como segundo juicio sobre una señal de código; aquí corre solo. Los falsos positivos (SENA, Ubaté, antenas) son una medida de eso, no un defecto de la cosecha.
4. **Contratos vs. procesos.** La referencia cortada no une versiones corregidas (`H2`/`H2A`) ni los números internos de la entidad con prefijo (`63200C1507 ...` está en el objeto, no en la referencia). Los contratos son una cota superior.
5. **Lectura manual parcial.** La clasificación señal/dudoso/ruido es una lectura mía de los objetos: completa para Aerocivil y para los 45 contratos del léxico telecom; **solo muestreada** (diez entidades y un recorte eléctrico) para los 1.101 contratos solo-NEG.
6. **Presupuesto.** `precio_base` del dataset; los que no traen valor utilizable quedan en 0 y caen bajo el piso, como en el radar. Los totales en pesos mezclan contratos de decenas de millones con obras de miles de millones: usar el conteo, no la suma.
7. **El dataset cambia a diario.** La cifra se reproduce solo aproximadamente: re-correr el script da otro número.

## 7. Lo dudoso, marcado

- **Aerocivil, luces de pista** (`26001324 H2`, $750 M, 3 procesos): eléctrica aeronáutica, ¿es de NEG?
- **Aerocivil, Tolú y San Andrés** (`26001212 H4` $600 M, `26001341 H4` $1.500 M): mantenimiento de infraestructura/instalaciones aeroportuarias; en o sobre el tope de $600 M.
- **Aerocivil, `26001491 H3`** (SPT/SIPRA Nororiente, $510 M): el texto es del oficio, pero ningún léxico lo reconoce; no está en el escape medido.
- **Territorio de las entidades nacionales** (límite 2): el radar hoy los ve como Bogotá.
- **Gobernación de Cundinamarca** (EPP para alturas en torres): suministro, no ejecución.
- **Comando Gaula y Dirección General Marítima** (cableado estructurado/telecom de edificio): ¿telecom en el sentido de NEG o TI?
- **Qué es «la entidad»**: NIT (agrega unidades: SENA, Distrito de Bogotá) o unidad ejecutora. Cambia la lista.
- **Los 1.101 contratos solo-NEG**: leídos por muestreo, no completos.
- **Obra eléctrica dispersa** (alumbrado público, subestaciones, fibra óptica; 73 contratos con la lente de lectura): parece oficio de NEG en una minoría y está repartida en decenas de entidades.

## 8. Cómo se reproduce

```
npx vitest run --config vitest.lever.config.ts
```

con `LEVER_SALIDA=<carpeta absoluta>` opcional para volcar `lever-informe.txt` y `lever-escape.json`. Sale a la red (datos.gov.co, dataset `p6dx-8zbt`), tarda ~1 minuto y no escribe nada en Firestore.
