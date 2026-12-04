# Tres mediciones: el amarillo que no avisa, la zona que el radar no mira, y lo que se ve antes de la apertura

> **Qué es esto.** Tres preguntas de Giovanny, medidas. **Solo medición y
> diseño**: no toca los filtros, ni el semáforo, ni `DEPARTAMENTOS_NEG`. Los
> importa de `main` y los aplica tal como están.
>
> **Cuenta usada: ninguna.** Solo lectura de dos conjuntos públicos de
> `datos.gov.co`. Recalculable con un comando:
>
> ```
> node <vite-node> scripts/sigp/medir-territorio-y-visibilidad.mjs --nit-competidor <solo-digitos>
> ```
>
> **No nombra al competidor ni escribe su NIT**, igual que las dos mediciones
> anteriores.

**Todo lo de abajo medido el 2026-12-03.** Ventana móvil de 12 meses. Léxico
**v1.1**. Semáforo **v1.1**. Piso de medición **$20.000.000**.

> **Sobre la precisión de las cifras.** La ventana se calcula en el instante de
> la corrida y el conjunto se actualiza, así que dos corridas del mismo día
> difieren en ~0,5 %: entre la primera y la última de hoy, las menores cuantías
> del territorio pasaron de 9.472 a 9.426. Los números de este documento son
> los de **la última corrida del 2026-12-03**. Esa deriva es la razón por la
> que cada cifra lleva su fecha.

---

## 1 · El amarillo por `MENOR_CUANTIA`

### 1.1 · De dónde salió (arqueología de `git`, no conjetura)

El motivo **no es viejo y no se acumuló por descuido**: nació hace tres
semanas, y nació como una concesión deliberada.

- En la **v1.0** el motivo **no existía**. La menor cuantía era **ROJA**, por
  `MODALIDAD_SIN_HISTORIAL`.
- El motivo **nace en la v1.1** — commit `9a2b0ea`, **12-nov-2026** — como el
  reemplazo de ese rojo. El motor lo dice sin ambigüedad: *«El amarillo no es
  duda: es una lista corta de verificación»*.
- La lista tiene **dos ítems**, escritos en `RESUMEN_V1_1`:
  **(a)** si tiene sorteo, y **(b)** si la manifestación de interés sigue
  abierta.
- Hubo un tercer ítem candidato —«cuántos manifestaron interés»— que **se midió
  y se descartó** porque no existe antes de decidir (0 de 349 en el registro;
  `proveedores_que_manifestaron` en cero en 29.354 filas). La razón quedó
  escrita: *«una lista con un ítem que nunca se puede llenar enseña a ignorar
  la lista entera»*.

**Qué intentaba advertir**, entonces: no «esto es riesgoso», sino «antes de
descartarla, verificá dos cosas». Era el precio de poder sacar el rojo sin
perder el aviso.

### 1.2 · Por qué hoy no advierte nada

Dos razones, y la segunda es la que manda:

1. **Está encendido en el 100 %** de las menores cuantías que el radar trae
   (2.008 de 2.008). Una bandera que se levanta siempre no distingue nada — es
   **la versión inversa del ítem que nunca se puede llenar**, y por lo tanto
   cae bajo el argumento que el propio commit de la v1.1 ya aceptó.
2. **El ítem (a) ya tiene su propio motivo.** `SORTEO` se activa con
   `cronograma.sorteo !== null`, es decir **solo cuando hay sorteo**. De los
   dos ítems de la lista, uno está duplicado por una bandera que sí discrimina.
   El único que `MENOR_CUANTIA` aporta de verdad es el **(b)**.

> Hay además un desfase de documentación que conviene arreglar cuando se toque
> el módulo: el bloque de comentarios **encabezado** de `semaforo.ts` sigue
> describiendo la v1.0 («ROJO modalidad ≠ mínima cuantía») y **no menciona
> `MENOR_CUANTIA` entre los amarillos**. El cuerpo del código sí es v1.1. No lo
> toqué: no es mi tarea cambiar el motor.

### 1.3 · La propuesta: `MANIFESTACION_SIN_CONFIRMAR`

Reemplazar el `MENOR_CUANTIA` general por un motivo que se active **solo
cuando el origen dice que hubo una fase de manifestación de interés y no se
conoce su fecha límite**.

**La propuesta no inventa ningún dato.** El proyecto ya tiene las tres piezas:

| Pieza | Dónde ya existe |
|---|---|
| El predicado | `faltaFechaManifestacion()` en `bandejaLicitaciones.ts` |
| La evidencia | `radar.fase` y `radar.fases_previas` en el documento |
| El discriminador | «Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes» también mapea a `menor_cuantia` — ser menor cuantía **no** implica que hubo manifestación |

Lo único que falta es **conectarlo al semáforo**.

### 1.4 · La medición: cuántas quedarían en amarillo

Universo: las **2.008** menores cuantías que el radar trae hoy (Bogotá +
Cundinamarca, ventana de 12 meses, modalidad de ingesta + léxico). Es el mismo
universo de `docs/reconciliacion-competidor.md`, reproducido.

Se midieron **tres señales del origen, por separado**, para no creerle a una
sola:

| Señal | n | % |
|---|---:|---|
| **A** · `fase` == la fase de manifestación | 625 | 31,1 % |
| **B** · la referencia trae el sufijo de esa fase (`fases_previas`) | 687 | 34,2 % |
| **C** · «Fecha de Publicacion (Manifestacion de Interes)» poblada | 640 | 31,9 % |
| **A ∪ B ∪ C** = «el origen dice que hubo» | **1.312** | **65,3 %** |

Dos verificaciones que importan: **C ⊆ A ∪ B** (cero filas con C y sin A ni B),
y **A ∩ B = ∅** — porque `separarFasesDeReferencia` saca la fase actual de
`fases_previas`. Así que `625 + 687 = 1.312` exacto: no es una bolsa, es una
**partición**.

### 1.5 · El resultado: una partición en tres estados que significan cosas distintas

| Estado | n | % | Qué significa |
|---|---:|---|---|
| **A** · puerta **abierta** | 625 | **31,1 %** | está en la manifestación: se puede entrar, y hay algo que hacer **hoy** |
| **B** · puerta **cerrada** | 687 | **34,2 %** | ya pasó: solo importa si NEG manifestó; si no, no hay nada que hacer |
| **—** · **no hay puerta** | 696 | **34,7 %** | nunca hubo manifestación: nada que verificar |

| | Hoy | Con la propuesta |
|---|---|---|
| Amarillo | **100,0 % (2.008 de 2.008)** | **65,3 % (1.312 de 2.008)** |
| Verde | 0 | **34,7 % (696 de 2.008)** |

**Una de cada tres menores cuantías cambia de color**, y las que siguen en
amarillo lo hacen por un hecho del origen, no por su modalidad.

De las 696 que pasan a verde, solo **5** llevan la etiqueta explícita «Sin
Manifestacion Interes»; las otras 691 son «Selección Abreviada de Menor
Cuantía» donde el origen simplemente nunca registró esa fase.

> **Salvedad honesta, y es la que puede tumbar la propuesta.** Para esas 691 no
> se puede distinguir «no tuvo manifestación» de «el origen no lo escribió».
> La asimetría es la misma que el módulo ya razonó para el léxico negativo: si
> decimos verde y en realidad la puerta estaba cerrada, Karen abre, mira y
> pierde un clic; si decimos amarillo siempre, no pierde nada pero tampoco
> aprende nada. **El costo del falso verde es un clic; el del amarillo
> universal es la lista entera.** Aun así, la decisión es de Giovanny: se puede
> adoptar solo el estado **A** como amarillo (31,1 %) y dejar B y «—» en verde,
> que es la versión más agresiva, o los dos (65,3 %), que es la conservadora.

Si el motivo se adopta, sube la versión del semáforo —la invariante 5 obliga—
y eso es un acto explícito con su recálculo, no un efecto colateral.

---

## 2 · Territorio ampliado

Zona de operación declarada por Giovanny (3-dic-2026): Bogotá, Boyacá (Tunja),
costa atlántica, Antioquia, Valle y Santander. La costa se mide **departamento
por departamento**, como se pidió.

Los nombres están escritos **tal como los publica SECOP II**, verificados
contra el agrupamiento real del conjunto. Van en el código y no en la línea de
comandos a propósito: la consola de Windows destroza los acentos y una tilde
perdida devuelve un cero silencioso — pasó en la primera corrida de este mismo
script, que dio 69 menores cuantías donde hay 9.426.

### 2.1 · Procesos que pasan léxico + piso de $20M

| Departamento | n | por mes | Valor | ¿Radar hoy? |
|---|---:|---:|---:|---|
| Distrito Capital de Bogotá | 1.993 | 166,1 | $ 1.052.416.045.987 | ✔ |
| Cundinamarca | 1.153 | 96,1 | $ 306.147.903.529 | ✔ |
| **Boyacá** | **1.112** | **92,7** | $ 317.808.649.193 | ✘ |
| **Antioquia** | **1.007** | **83,9** | $ 722.940.675.595 | ✘ |
| **Valle del Cauca** | 759 | 63,3 | $ 487.901.405.293 | ✘ |
| **Santander** | 709 | 59,1 | $ 198.035.276.523 | ✘ |
| **Bolívar** | 388 | 32,3 | $ 190.966.250.433 | ✘ |
| **Cesar** | 288 | 24,0 | $ 248.665.025.172 | ✘ |
| **Atlántico** | 206 | 17,2 | $ 100.123.228.750 | ✘ |
| **La Guajira** | 192 | 16,0 | $ 111.627.635.625 | ✘ |
| **Magdalena** | 184 | 15,3 | $ 1.164.079.043.613 | ✘ |
| **Córdoba** | 175 | 14,6 | $ 82.609.923.679 | ✘ |
| **Sucre** | 146 | 12,2 | $ 84.627.035.379 | ✘ |
| **TOTAL zona** | **8.312** | **692,7** | | |
| **Lo que el radar NO mira hoy** | **5.166** | **430,5** | **$ 3.709.384.149.255** | |

**El radar vería ×2,6 lo que ve hoy.** Y el costo está del mismo lado de la
balanza: **+430 procesos por mes**, contra los ~260 de hoy. No es un ajuste de
filtro; es triplicar la cola.

Nulos o ceros de presupuesto: **5 en toda la zona** (3 en Bogotá, 2 en
Cundinamarca). El piso los deja entrar, como manda la decisión, y aquí no
mueven nada.

### 2.2 · Qué modalidad trae el volumen nuevo

| Modalidad | n | por mes | Valor |
|---|---:|---:|---:|
| `menor_cuantia` | 2.865 | 238,8 | $ 1.363.485.077.456 |
| `minima_cuantia` | 1.765 | 147,1 | $ 100.829.414.828 |
| `regimen_especial` | 536 | 44,7 | $ 2.245.069.656.971 |

Dos lecturas que conviene no mezclar:

- **El valor engaña.** El régimen especial son 536 procesos (10 % del volumen)
  pero $2,2 billones (60 % del valor) — y cae **en rojo** por modalidad en el
  semáforo, porque NEG no tiene historia ahí. Mirarlo por plata invierte la
  prioridad.
- **El outlier de Magdalena está localizado**: de sus $1,16 billones,
  **$1,13 billones son 47 procesos de régimen especial**. Sus menores cuantías
  son $31.331.730.018 en 78 procesos. Magdalena no es un departamento rico en
  lo que NEG hace; es un departamento con unos pocos contratos enormes de
  régimen especial.
- **Boyacá sí lo es.** Sus menores cuantías son **702 procesos por
  $212.754.482.429** — el mejor fondo de menor cuantía fuera de Bogotá, en la
  modalidad donde están los tres contratos más grandes de la historia de NEG.

### 2.3 · Limitación territorial MiPyme: **la fuente no lo trae**

**No se estima.** El conjunto de PROCESOS tiene **60 columnas** y **ninguna**
dice si el proceso salió limitado a Mipymes, ni si la limitación fue nacional o
territorial. El de CONTRATOS tiene 95 columnas y solo una se acerca:
**`es_pyme`** (4.917.985 «No» / 827.535 «Si»), que describe **al contratista**,
no al proceso. Es otra pregunta y no sirve de reemplazo.

Tampoco hay forma de saber cuántas solicitudes de limitación recibió la
entidad.

Lo que **sí** se puede medir es el universo donde la limitación **cabe** —
procesos bajo el umbral—, y va en el bloque 3.

### 2.4 · Quién ganó ahí en los últimos 3 años

Contratos **firmados** desde 2023-12-04 (`jbjy-vk9h`, `documento_proveedor`).
Se usa el conjunto de contratos y no el de procesos por una razón medida:
`nit_del_proveedor_adjudicado` viene «No Definido» en el 52,7 % de las filas
adjudicadas, mientras que `documento_proveedor` viene lleno.

| Departamento | NEG | Valor NEG | Competidor | Valor competidor |
|---|---:|---:|---:|---:|
| Distrito Capital de Bogotá | 7 | $ 464.762.810 | 26 | $ 11.718.250.309 |
| Cundinamarca | 2 | $ 28.541.858 | 2 | $ 789.866.196 |
| **Boyacá** | **1** | **$ 32.000.000** | 0 | $ 0 |
| **Antioquia** | **1** | **$ 149.979.453** | 0 | $ 0 |
| Tolima (fuera de la zona) | 0 | $ 0 | 1 | $ 3.438.027.475 |

**Este es el hallazgo del bloque.** NEG **ya ganó** en los dos departamentos
más grandes que el radar no mira: Boyacá y Antioquia. No es una hipótesis sobre
un mercado nuevo — es trabajo que ya se hizo sin que el radar lo mostrara. El
de Antioquia ($149.979.453) es, de hecho, el **segundo contrato más grande de
NEG en los últimos 3 años**.

Y el competidor **no está ahí**: 28 de sus 29 contratos de la zona son Bogotá y
Cundinamarca. **La expansión territorial no es una respuesta a él.** Es otra
decisión, con otro argumento.

---

## 3 · Visibilidad antes de la apertura

### 3.1 · Por qué importa

Una Mipyme colombiana puede **pedir** la limitación a Mipymes en procesos por
debajo de US$125.000, y la entidad queda obligada si recibe **al menos dos
solicitudes un día hábil antes del acto de apertura** (Decreto 1082 de 2015,
art. 2.2.1.2.4.2.2, modificado por el Decreto 1860 de 2021, art. 5). El valor
de ver un proceso antes de la apertura no es informativo: hay una **puerta con
fecha**.

Dos límites de alcance, dichos antes de los números:

- La limitación a Mipymes **colombianas** es obligatoria si se cumplen las
  condiciones; la limitación **territorial** es **facultativa** de la entidad
  (concepto C-174 de 2026 de la ANCP-CCE). Esto mide dónde **cabe** pedirla,
  no cuántas se pidieron ni cuántas se concedieron.
- «Dos solicitudes» es un hecho de **otras** empresas. Nada de lo medido aquí
  dice que la limitación vaya a darse.

### 3.2 · El umbral, con su fuente

**US$125.000 = COP$511.708.497 para 2026.**

Tomado de la **fuente primaria**: oficio del **Ministerio de Comercio,
Industria y Turismo**, Radicado **2-2026-002760** del **3 de febrero de 2026**,
dirigido a la Subdirección de Gestión Contractual de Colombia Compra Eficiente,
«calculado por la Oficina de Estudios Económicos de este Ministerio», en
cumplimiento del art. 5 del Decreto 1860 de 2021. El oficio trae **un solo
umbral**: no varía por tipo ni por orden de entidad.

Dos precisiones que evitan errores:

- **La tasa la determina el MinCIT cada dos años, no es la TRM** de la
  Superintendencia Financiera, y **no la calcula Colombia Compra Eficiente** —
  CCE publica el valor que el Ministerio ya determinó (concepto C-600 de 2026).
- El umbral de **2025 era COP$533.287.768**, *más alto*. No se deben mezclar.

### 3.3 · ¿Trae el conjunto los procesos antes de la apertura? **Sí — y el campo no es el que parecía**

**La trampa, primero.** La columna que parecía la respuesta —
`fecha_de_publicacion_fase_2`, «Fecha de Publicacion (Fase Borrador)»— **no es
una fecha anterior**: es el **mismo instante** que `fecha_de_publicacion_del`
corrido 5 horas, o sea la misma marca en hora de Colombia (UTC−05:00) en vez de
UTC.

Verificado sobre **todas** las filas, no sobre una muestra:
**100,0 % (1.688 de 1.688)** con diferencia de **exactamente 5,0 h**, mínimo
5,0 y máximo 5,0. Restar esas dos columnas da «0 días» y parecería un hallazgo:
es un artefacto de zona horaria.

**El campo que sí lo distingue es `fase`.** Un proceso en etapa de proyecto de
pliego tiene `fase = 'Presentación de observaciones'`, su propio
`estado_del_procedimiento` («Publicado», «Evaluación», «Cancelado»…) y **una
sola fila** en el conjunto — verificado: la fase de selección **no** aparece
como una segunda fila con la misma referencia, así que la anticipación no se
mide restando dos filas.

| | n | % |
|---|---:|---|
| Universo (léxico + piso de $20M, 13 departamentos) | 8.312 | |
| En una fase de proyecto de pliego | **1.620** | **19,5 %** |
| …con plazo de recepción de respuestas declarado | 1.620 | **100,0 %** |

### 3.4 · Con cuánta anticipación

Medida como `fecha_de_recepcion_de` («Fecha de Recepcion de Respuestas») −
`fecha_de_publicacion_del`, en **días hábiles**, con los festivos de
`calendarioColombia.ts` descontados.

| | Días hábiles |
|---|---:|
| **Mediana** | **13** |
| p10 / p25 | 9 / 11 |
| p75 / p90 | 15 / 18 |
| mín / máx | **5** / 82 |
| ≥ 1 día hábil | **100,0 % (1.620 de 1.620)** |
| ≥ 2 días hábiles | **100,0 %** |
| ≥ 5 días hábiles | **100,0 %** |

Distribución (días hábiles → cuántos procesos):

```
  5    1
  6    6
  7   21  ████
  8   48  █████████
  9   99  ███████████████████
 10  171  █████████████████████████████████
 11  231  ████████████████████████████████████████████
 12  214  █████████████████████████████████████████
 13  160  ██████████████████████████████
 14  168  ████████████████████████████████
 15  137  ██████████████████████████
 16  107  ████████████████████
 17   86  ████████████████
 18   49  █████████
 19   44  ████████
 20   29  ██████
 21   16  ███
 22    7
 23    7
 24    3
 25    3
 26    4
 29    2
>30    7
```

**El mínimo de la muestra entera es 5 días hábiles.** El decreto pide que la
solicitud llegue **un** día hábil antes de la apertura. Así que el tiempo
alcanza en el 100 % de los casos, con holgura de al menos cuatro días.

> **Y el sesgo es conservador**: el acto de apertura ocurre **después** del
> cierre de recepción de observaciones, así que el tiempo real es **igual o
> mayor** que lo medido. El dato no infla la oportunidad; la subestima.

### 3.5 · El universo donde cabe pedir la limitación

| | n | % | por mes |
|---|---:|---|---:|
| Pasan léxico + piso de $20M y están **bajo** el umbral | **6.928** | **83,3 %** | **577,3** |
| Por **encima** del umbral (no cabe limitación) | 1.379 | 16,6 % | — |
| Sin valor legible (nulo o cero), aparte | 5 | 0,1 % | — |

Valor de los 6.928: **$1.198.179.093.723**.

**Solo en el territorio que el radar ya mira:** 2.539 procesos
(**211,6 por mes**).

**La intersección completa que pide la pregunta** —pasan el léxico, superan el
piso de $20M, están bajo el umbral de US$125.000 **y** están visibles en etapa
de proyecto de pliego—:

> **1.252 procesos en 12 meses = 104,3 por mes.**

### 3.6 · ¿Dice algún campo que un proceso salió limitado a Mipymes? **No**

- **PROCESOS** (60 columnas): no hay campo de limitación. Ni nacional ni
  territorial.
- **CONTRATOS** (95 columnas): solo `es_pyme`, que describe al **contratista**.
- Cuántas solicitudes recibió la entidad: **no se puede saber**.
  `proveedores_que_manifestaron` es de la manifestación de interés de la menor
  cuantía —otra figura— y ya se midió en cero en las 29.354 filas del filtro.

**No se estima nada de esto.**

---

## 4 · Lo que esto es, lo que no, y lo que queda decidido por Giovanny

- **ES**: tres mediciones y una propuesta de diseño para el motivo del
  semáforo.
- **NO ES**: un cambio. No se tocó `semaforo.ts`, ni el léxico, ni
  `DEPARTAMENTOS_NEG`, ni el radar.
- **Salvedad del bloque 1**: para 691 de las 696 que pasarían a verde no se
  puede distinguir «no tuvo manifestación» de «el origen no lo escribió».
- **Salvedad del bloque 2**: el léxico se aplica sobre la categoría y la
  descripción del proceso, igual que el radar; pero `clasificarProceso` fue
  calibrado con procesos de Bogotá y Cundinamarca, y nada garantiza que el
  vocabulario de un pliego de Sucre se parezca. Eso **no se midió** y es el
  primer riesgo de la ampliación.
- **Salvedad del bloque 3**: mide dónde **cabe** pedir la limitación, no
  cuántas se pidieron, ni si la entidad la concedió.

**Lo que queda para que Giovanny decida, y no se decide acá:**

1. **El amarillo**: ¿se adopta `MANIFESTACION_SIN_CONFIRMAR`? ¿En su versión
   conservadora (A y B en amarillo, 65,3 %) o agresiva (solo A, 31,1 %)?
   Cualquiera de las dos sube la versión del semáforo y obliga a un recálculo
   explícito.
2. **El territorio**: ampliar a Boyacá y Antioquia primero tiene el argumento
   más duro —NEG **ya ganó** en los dos—, pero cuesta **+176,6 procesos por
   mes**. Toda la zona cuesta +430,5 por mes y multiplica la cola por 2,6. El
   cupo semanal protege el esfuerzo, no la atención.
3. **La visibilidad previa**: hay **104,3 procesos por mes** visibles con una
   mediana de **13 días hábiles** antes del cierre de observaciones, donde cabe
   pedir la limitación a Mipymes. El radar hoy **no mira esa fase**. Si se
   decide mirarla, es un cambio al filtro de ingesta —hoy el radar trae lo que
   ya está en fase de oferta— y por lo tanto otra decisión, con su propia
   medición de ruido.
