# SIPRA y SPT en el léxico telecom/alturas — medición

Medición de solo lectura, tomada el 2026-12-21 sobre datos públicos de SECOP II
(datos.gov.co). No cambia ningún criterio del radar; entrega números para que
otra persona decida el alcance. Script: `scripts/sigp/sipra-spt.pozo.ts`
(`npx vitest run --config vitest.sipra-spt.config.ts`).

## 1. La pregunta y el resultado en una línea

La pregunta: ¿conviene agregar `SIPRA` y `SPT` a `TERMINOS_TELECOM_ALTURAS`,
para pescar el proceso de Aerocivil «SPT y SIPRA regional Nororiente»
($510 M), que hoy el radar no ve porque su texto solo usa las siglas?

El resultado: **`SIPRA` sí se puede agregar y rescata exactamente un contrato
(el de los $510 M, 2 de sus 3 procesos-fase, $1.020 M sumados). `SPT` no se
puede agregar sin tocar el tokenizador y, además, no aportaría nada que `SIPRA`
no aporte. Y la mayoría de lo que hoy se escapa y trae estas siglas (8 de 10
procesos no persistidos, $1.732 M de $2.752 M) no declara ningún código
aceptado, así que seguiría escapándose aunque el término esté en el léxico.**

## 2. Método y por qué

**Parámetros** (los de las mediciones anteriores): ventana de 365 días
(`coalesce(fecha_de_publicacion_del, fecha_de_recepcion_de)`, la misma
expresión de la ingesta); las 4 modalidades de `MODALIDADES_INGESTA`;
territorio `DEPARTAMENTOS_INGESTA` (Bogotá, Cundinamarca, Boyacá, Antioquia);
piso `PISO_PRESUPUESTO_COP` ($20 M). El universo de la ventana son 102.515
filas; se cosecha sin truncar (el script falla si lo traído no cuadra con
`count(*)`).

**Por qué `like '%SIGLA%'` en el servidor y token en el cliente.** El servidor
solo entiende subcadenas, y «SPT» vive dentro de otras palabras. La subcadena es
un superconjunto del token, así que no se pierde ningún caso; después el cliente
se queda solo con los procesos donde la sigla es una palabra completa tras
`normalizarObjeto` (el normalizador del radar). Así se evitan los falsos
positivos por subcadena: en la ventana aparecieron `SIPRAS` (1), `SISPT` y
`CPMSPTR` (2), y en una exploración aparte `SYSPT` y `SISPT`, que no son ninguna
de las dos siglas. El patrón es un único `%SIGLA%`, sin comodines intermedios.

**Por qué se usa el clasificador real.** Cada fila pasa por `ingerirSecop()`:
nada del criterio se reimplementó. Lo único hipotético es «¿y si la sigla fuera
término?», y se evalúa sobre la rama del código secundario con
`origenEnSecundarios` y `origenCodigoNeg` del repo, que comparan **dígitos**
(los secundarios vienen a veces `V1.72103300` y a veces `V172103300`). Se
lee el campo `descripci_n_del_procedimiento`, que es el que lee el clasificador;
cuando la sigla estaba solo en el nombre se anota aparte.

**Unidades.** *Proceso* = un `id_del_proceso`. *Contrato* = entidad +
`referencia_del_proceso` cortada en el primer « (». Los sufijos de fase
(`H2`, `H2A`, `H3`) no se cortan porque no van entre paréntesis en estos
casos: `26001246 H2` y `26001246 H2A` cuentan como dos contratos aunque
probablemente sean la misma contratación reabierta (ver §7).

## 3. Los dos muros de SPT (hecho verificado en el código, no medido)

`terminosDelObjeto` filtra las palabras con `p.length >= LARGO_MINIMO_PALABRA`
(= 4) **antes** de armar los bigramas. Consecuencias:

1. **`SPT` (3 letras) no puede existir como término**, ni suelto ni dentro de un
   bigrama como `SISTEMA SPT`: se descarta antes de que los bigramas se formen.
   Es el mismo muro que impide `LUZ OBSTRUCCION`, documentado en
   `docs/escape-telecom-secundarios.md`. Para SPT esta medición es
   **informativa** (cuánto nos perdemos), no una propuesta implementable: tocar
   el tokenizador queda fuera de alcance.
2. **La adyacencia se recompone.** Al caer `SPT`, las palabras que quedan a
   ambos lados pasan a ser vecinas en el array filtrado y forman un bigrama que
   en el texto no existe. Caso real de esta misma medición: «SISTEMAS SPT Y
   SIPRA DE LOS AEROPUERTOS» produce `SISTEMAS SIPRA`, y el texto del
   Ministerio de Salud produce `SISTEMAS TIERRA`-tipo uniones del mismo estilo.
   Esto no rompe `PUESTA TIERRA` (no hay nada corto entre «PUESTA A TIERRA»
   salvo la «A», ya prevista), pero significa que ningún bigrama construido
   alrededor de una sigla corta describe algo que el texto dijo.

**`SIPRA` (5 letras) sí pasa el filtro** y puede ser término, suelto
(`SIPRA`) — por eso no depende de la adyacencia.

## 4. SIPRA

Con la sigla como token (cualquier descripción): 15 procesos, 7 contratos,
$4.753 M en todo el país. La subcadena trajo 16; el que sobra es `SIPRAS`.

**En territorio y sobre el piso: 14 procesos, 6 contratos, $3.401 M.** (Ninguno
sin valor ni bajo el piso; ninguno con la sigla solo en el nombre.) Fuera de
territorio hay 1 más: ESSMAR E.S.P. (Magdalena), $1.352 M, «optimización de
sistemas de puesta tierra (SPT) y sistema integral de protección contra rayos
(SIPRA)», principal 72141119 (familia 7214, que no es de las de NEG).

Lectura de los objetos, señal contra ruido (los 14 en territorio):

| Lectura | Procesos | Contratos | Qué es |
|---|---|---|---|
| Oficio real de NEG | 13 | 5 | 12 de Aerocivil (mantenimiento de sistemas de puesta a tierra / SPT y SIPRA de aeropuertos y estaciones, regionales Norte, Noroccidente y Nororiente) y 1 consultoría de diseño del SIPRA del campus de la IU Pascual Bravo ($48,6 M) |
| Marginal / dudoso | 1 | 1 | Colegio distrital (MACS-11-26, $22 M, régimen especial): mantenimiento general con 11 ítems —tableros, motobombas, impermeabilización, plomería— donde «mantenimiento del sistema SIPRA» es el octavo. Es mantenimiento locativo, no un proceso de SIPRA |
| Ruido puro | 0 | 0 | — |

Por **qué** no hay ruido de verdad: SIPRA (sistema integral de protección
contra rayos) es una sigla muy específica del oficio; en la ventana nadie la
usa en otro sentido. La precisión del término es alta; el problema, como
muestra §6, no es el texto sino el código.

## 5. SPT

Con la sigla como token: 9 procesos, 5 contratos, $3.794 M en el país. La
subcadena trajo 11; sobran `SISPT` y `CPMSPTR`.

**En territorio y sobre el piso: 7 procesos, 3 contratos, $2.271 M**, todos con
la sigla en la descripción. Fuera de territorio: ESSMAR (la misma de arriba) y
un proceso de Planeación Municipal de Cali ($170 M, digitalización de planos
para un sistema de información geográfica) donde la sigla aparece solo en el
nombre —no se alcanzó a ver con qué sentido; se marca dudoso—.

**Reparto de los dos oficios con la misma sigla.**

- **Puesta a tierra: 7 de 7** en territorio (Aerocivil ×6 con «SISTEMAS SPT Y
  SIPRA…», Ministerio de Salud ×1 con «Sistemas de Puesta a Tierra (SPT)»), más
  ESSMAR fuera de territorio.
- **Ensayo geotécnico Standard Penetration Test: 0.** Ningún proceso de las 4
  modalidades en 365 días usa «SPT» como ensayo de suelos.

Dos advertencias. Primero, que son puesta a tierra es lectura de los objetos
(el heurístico por regex del script solo marcó 1 de 7, porque los textos de
Aerocivil dicen «SPT y SIPRA» sin escribir «tierra»; se confirma porque la misma
entidad, en la regional vecina, escribe «puesta a tierra y SIPRA»). Segundo, el
0 de geotecnia es solo para estas 4 modalidades; los estudios de suelos suelen
contratarse por concurso de méritos o licitación, que el radar no ingiere, así
que esa cifra no dice nada de ese universo.

**SPT no agrega nada que SIPRA no agregue**: todo proceso con SPT que hoy no se
persiste trae también SIPRA en la misma frase. Con SIPRA en el léxico basta.

## 6. La pregunta de fondo: ¿ya trae un código aceptado?

La vía telecom/alturas solo se consulta en la rama del **código secundario**
(`secundario !== null && (coincide || telecom.coincide)`) y produce `probable`
con señal `codigo_en_secundarios`. Es decir: el texto solo decide si el código
ya es de NEG. Por eso se parten los procesos (territorio ∧ ≥ piso ∧ sigla en la
descripción; ambas siglas, sin duplicar) según el código, comparado por dígitos
con `origenCodigoPorDigitos`:

| Grupo | Procesos | Contratos* | Presupuesto | Qué pasa |
|---|---|---|---|---|
| **A.** Principal ya aceptado | 4 | 2 | $648,6 M | Ya persisten hoy por código; el término es irrelevante |
| **B.** Secundario aceptado | 3 | 2 | $1.161,4 M | Entrarían al coincidir el texto. De los 3, **1 ya persiste hoy** (MSPS, $141,4 M: su texto ya trae `PUESTA TIERRA`); **2 serían nuevos** ($1.020 M, contrato de Nororiente) |
| **C1.** Sin código alguno | 0 | 0 | $0 | — (y la vía telecom no se consulta sin código) |
| **C2.** Código principal de otra familia, ningún secundario aceptado | **8** | **4** | **$1.732 M** | **Seguirían afuera aunque el término esté** |

*Un contrato puede aparecer en dos grupos: el de Nororiente (26001491 H3) tiene
2 procesos-fase en B y 1 en C2.

**Con código aceptado (A+B): 7 procesos, 4 contratos, $1.810 M. Sin ningún
código aceptado (C1+C2): 8 procesos, 4 contratos, $1.732 M.**

Dicho con todas las letras: **de los 10 procesos que hoy NO persisten y traen
estas siglas, 8 (80 %; $1.732 M de $2.752 M = 63 %) no declaran ningún código
aceptado, y agregar los términos no los rescata.** Solo 2 procesos —un solo
contrato, los $510 M— se ganan con `SIPRA`.

### Las listas

**A (ya persisten):** CO1.REQ.10558582, 10613916, 10667849 (Aerocivil,
regional Norte, $200 M cada una, contrato 26001312 H3; entran por 7215/7210/8310
principal) y CO1.REQ.10893220 (IU Pascual Bravo, $48,6 M, principal 81102700).

**B (secundario aceptado):**
- CO1.REQ.11186715 y CO1.REQ.11232946 — Aerocivil, «mantenimiento preventivo y
  correctivo a los sistemas SPT y SIPRA… regional Nororiente», $510 M cada una;
  principal 39121600 (equipo eléctrico), secundario `72103300` (aceptado).
  **Estos son los que se ganan con SIPRA.** Hoy: `codigo_fuera_de_familia`.
- CO1.REQ.10716722 — Ministerio de Salud, diseño de SPDA y SPT, $141,4 M;
  secundarios 72151500, 81101701… Ya persiste hoy.

**C2 (sin código aceptado — no se rescatan):**
- CO1.REQ.10479748, 10509570, 10524701 (contrato `26001246 H2`) y 10652307,
  10741318, 10773472 (`26001246 H2A`) — Aerocivil, «adquirir y mantener los
  sistemas de puesta a tierra y SIPRA… regional Noroccidente», $200 M cada
  uno, $1.200 M. Principal 39121600/39121621, secundarios 39121600/39121621
  (equipo eléctrico, ninguno aceptado). **Su texto ya coincide hoy con
  `PUESTA TIERRA`**: lo que falta es el código, no el término.
- CO1.REQ.11406975 — la tercera fase del contrato de Nororiente, $510 M:
  principal 39121600 y **ningún secundario declarado**, aunque sus dos hermanas
  traen `72103300`. Con SIPRA sigue fuera.
- CO1.REQ.10436179 — colegio distrital, $22 M (el marginal de §4).

## 7. Lo dudoso, con su razón

1. **Una muestra mínima.** Todo el efecto incremental descansa en un solo
   contrato. Cualquier porcentaje de este documento es fragil: se reporta
   porque lo pidió la pregunta, no porque sea estable.
2. **Fases del mismo contrato con códigos distintos.** Las tres fases de
   Nororiente declaran códigos diferentes; la tercera quedaría afuera aunque
   el contrato entre por las otras dos. Es un efecto de que la ingesta
   persiste por `id_del_proceso`.
3. **`H2` y `H2A`.** Contados como dos contratos por la regla de corte. Si son
   la misma contratación reabierta, los contratos de C2 son 3 y no 4.
4. **Territorio = sede de la entidad.** Aerocivil figura en Bogotá aunque las
   regionales Norte, Noroccidente y Nororiente probablemente trabajan fuera
   de territorio de NEG. El radar no puede saberlo; esta medición tampoco.
5. **SPT geotécnico = 0 solo en 4 modalidades** (ver §5), y la identificación
   de «puesta a tierra» es lectura del texto, no un campo.
6. **El proceso de Cali** (SPT solo en el nombre) no se pudo interpretar.
7. **Los negativos no se aplican en la vía telecom** (así está el código y así
   se midió); si se agregara SIPRA no habría freno adicional. Con estos datos
   no hace falta, pero no está medido contra otro universo.
8. **Una foto del día.** SECOP cambia diario; el script se puede volver a
   correr.

## 8. Lo que NO se decide aquí

No se agrega ningún término, no se toca el tokenizador, no se propone abrir
códigos como 3912 o 7214 (el código aceptado es otra decisión, con su propio
riesgo de ruido: ya se midió en `docs/escape-telecom-secundarios.md` §4 que
abrir por código sin texto agrega obras mayores fuera de capacidad). La
medición deja los números para esa decisión.
