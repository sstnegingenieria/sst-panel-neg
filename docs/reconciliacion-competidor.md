# Reconciliación del competidor — dos cifras verdaderas que no coinciden

> **Qué es esto.** La continuación de `docs/medicion-competidor.md`. Allá se
> midió lo ADJUDICADO; acá se explica por qué la cifra de FACTURACIÓN del
> competidor es otra, se confirman los dos contratos nuevos de NEG, y se cruza
> **todo el histórico** del competidor contra el radar.
>
> **Cuenta usada: ninguna.** Solo lectura de tres conjuntos públicos de
> `datos.gov.co`. **Recalculable con un comando**, y cada número con su fecha:
>
> ```
> node <vite-node> scripts/sigp/reconciliar-competidor.mjs --nit <solo-digitos>
> ```
>
> **No toca los filtros ni el semáforo.** Los importa de `main` y los aplica tal
> como están.
>
> **No nombra al competidor ni escribe su NIT**, igual que la medición anterior.

**Todo lo de abajo medido el 2026-12-03.** Ventana móvil de 12 meses:
**2025-12-03 → 2026-12-03**. Léxico **v1.1**. Semáforo **v1.1**.

---

## 1 · Los dos contratos nuevos de NEG — confirmado, son los dos del SENA

**Sí: los 2 procesos adjudicados a NEG en la ventana son los dos contratos con
el SENA**, ambos de septiembre de 2026. Eso explica por qué una medición hecha
hace poco más de un mes decía «NEG, 0 en 2026»: **los contratos no existían
todavía.**

| Operación | Entidad | Municipio | Adjudicado | Firmado | ¿Lo trae el radar? |
|---|---|---|---|---:|---:|---|
| `MC-RDC-CFAFC-0011-2026` | SENA — Grupo de Apoyo Administrativo Intercentros CGA y CFAFC | **Bogotá** (Distrito Capital) | $ 72.944.350 (17-sep-2026) | $ 85.509.163 (18-sep-2026) | **✔ SÍ** |
| `MC-BYC-CGAFE-027-2026` | SENA Regional Boyacá — Grupo Administrativo CGAFE | **Tunja (Boyacá)** | $ 32.000.000 (16-sep-2026) | $ 32.000.000 (24-sep-2026) | **✘ NO — territorio** |

Las dos son **mínima cuantía** (dentro del universo de ingesta) y las dos tienen
señal **`codigo_en_familia`** — el código UNSPSC cae en la familia de NEG. La de
Tunja **solo se escapa por el territorio**: `esTerritorioNeg` cubre Bogotá y
Cundinamarca, y Boyacá no está. Nada más la excluye.

> Dato de la misma fila que vale aparte: la de Bogotá se **firmó por
> $12.564.813 más de lo adjudicado**. Ese delta es la razón nº 2 de la sección
> siguiente, vista en un caso propio.

---

## 2 · Por qué hay dos cifras de facturación, y las dos son ciertas

### Lo que mide cada conjunto

| | ADJUDICADO | FIRMADO |
|---|---|---|
| Conjunto | `p6dx-8zbt` (Procesos SECOP II) | `jbjy-vk9h` (Contratos Electrónicos SECOP II) |
| Campo de valor | `valor_total_adjudicacion` | `valor_del_contrato` |
| Reloj | `fecha_adjudicacion` | `fecha_de_firma` |
| Qué es | la **decisión** del proceso | el **contrato** |

### Las cifras, lado a lado

| El competidor | ADJUDICADO | FIRMADO |
|---|---:|---:|
| Histórico | **58 procesos** · $ 13.553.188.210 | **62 contratos** · $ 20.257.120.302 |
| Ventana de 12 meses | **7 procesos** · **$ 3.361.228.906** | **9 contratos** · **$ 7.615.612.078** |
| Año calendario 2026 | — | **7 contratos** · **$ 6.253.636.132** |

| NEG | ADJUDICADO | FIRMADO |
|---|---:|---:|
| Histórico | **24 procesos** · $ 1.176.447.833 | **23 contratos** · $ 1.683.399.411 |
| Ventana de 12 meses | **2 procesos** · $ 104.944.350 | **2 contratos** · $ 117.509.163 |

### Las cuatro razones de la diferencia

1. **Conjunto distinto.** Un proceso adjudicado y un contrato firmado son dos
   hechos distintos, en dos conjuntos distintos.
2. **Campo distinto.** `valor_total_adjudicacion` ≠ `valor_del_contrato`. El
   caso más fuerte del histórico del competidor: un proceso adjudicado por
   **$412.911.585** se firmó por **$661.001.048** — $248 millones de diferencia
   en la misma operación.
3. **Reloj distinto.** La firma cae días o semanas después de la adjudicación,
   así que una misma operación puede caer en ventanas distintas.
4. **Cobertura distinta.** El lado ADJUDICADO es un **piso**: el NIT del
   adjudicado viene vacío en **52,7 %** de las filas adjudicadas del conjunto y
   lo ganado en consorcio es invisible. El lado FIRMADO trae
   `documento_proveedor` lleno.

### Sobre la cifra de $6.044M

**No reproduce exactamente** con ninguna definición limpia que se pueda
construir hoy. Las dos cifras limpias que la rodean son:

- **$ 6.253.636.132** — contratos firmados en el **año calendario 2026** (7). La
  cifra de $6.044M queda **3,4 % por debajo** de esta.
- **$ 7.615.612.078** — contratos firmados en la **ventana móvil de 12 meses** (9).

La explicación más probable de la diferencia de 3,4 % es la **fecha de la
medición**: el conjunto de contratos se actualiza, y el valor de un contrato
cambia con adiciones (`ultima_actualizacion` existe como campo). No se fuerza el
empate: **lo que importa es que $3.361M y una cifra del orden de $6.000M no se
contradicen** — son dos conjuntos, dos campos y dos relojes.

> **Para el indicador de la entrega:** si el indicador principal es «facturación
> adjudicada del año comparada con la del competidor», hay que **fijar cuál de
> los dos conjuntos manda y escribirlo**, porque la misma pregunta tiene dos
> respuestas que difieren en más del doble. El conjunto de **CONTRATOS** es el
> más completo; el de **PROCESOS** es el que el radar puede ver.

### Los 9 contratos de la ventana, uno por uno

| Firma | Valor | Modalidad | Territorio | Entidad |
|---|---:|---|---|---|
| 2026-08-01 | $ 129.121.740 | menor cuantía | Bogotá | INRAVISIÓN |
| 2026-07-29 | **$ 3.438.027.475** | **licitación pública** | **Tolima / Melgar** | CACOM-4 |
| 2026-07-15 | $ 1.500.000.000 | menor cuantía | Bogotá | Armada Nacional, Base Naval nº 6 |
| 2026-06-25 | $ 600.000.000 | menor cuantía | Cundinamarca | ESM Comando Aéreo de Combate nº 1 |
| 2026-06-23 | $ 76.114.036 | menor cuantía | Bogotá | Archivo General de la Nación |
| 2026-06-02 | $ 287.455.057 | menor cuantía | Bogotá | INRAVISIÓN |
| 2026-04-30 | $ 222.917.824 | mínima cuantía | Bogotá | SENA Dirección General |
| 2025-12-30 | $ 700.974.898 | menor cuantía | Bogotá | SENA Distrito Capital — CGI |
| 2025-12-18 | $ 661.001.048 | menor cuantía | Bogotá | SENA Dirección General |

**Un solo contrato explica $3.438.027.475 de la brecha**: la licitación pública
de Melgar (Tolima). Queda fuera del radar **dos veces** — por modalidad
(`licitacion_publica` no está en el universo de ingesta) y por territorio.

---

## 3 · Bloque SENA — el mismo cliente, el mismo instrumento, resultados distintos

Juntando las dos operaciones de NEG con los procesos del SENA del competidor:

| | Proceso | Municipio | Valor | ¿Lo trae? | Señal |
|---|---|---|---:|---|---|
| **NEG** | `MC-RDC-CFAFC-0011-2026` | Bogotá | $ 72.944.350 | **✔** | `codigo_en_familia` |
| **NEG** | `MC-BYC-CGAFE-027-2026` | **Tunja (Boyacá)** | $ 32.000.000 | **✘ territorio** | `codigo_en_familia` |
| competidor | `MC-DG-DAF-005-2026` | Bogotá | $ 152.074.704 | **✔** | `codigo_en_familia` |
| competidor | `SAMC-DC-CICG-014-2025` | Bogotá | $ 235.632.775 | **✔** | `codigo_en_familia` |
| competidor | `SAMC-DC-CEET-076-2025` | Bogotá | $ 410.484.808 | **✔** | `codigo_en_familia` |
| competidor | `MC-CMC-CBA-0033-2020` | Mosquera (Cundinamarca) | $ 28.957.094 | **✔** | `codigo_en_familia` |
| **competidor** | `SAM-DC-CDM-002-2025` | Bogotá | **$ 700.974.898** | **✘ familia UNSPSC** | `codigo_fuera_de_familia` · **el texto sí coincidía** |
| **competidor** | `SAMC-DG-DAF-0001-2025` | Bogotá | **$ 412.911.585** | **✘ familia UNSPSC** | `codigo_fuera_de_familia` · **el texto sí coincidía** |
| competidor | `SAMC-DC-CEET-043-2025` | Bogotá | $ 418.526.899 | **✔ por otra fase** | ver abajo |

**Los dos filtros que fallan en el SENA son distintos y hay que no confundirlos:**

- Lo de NEG que se escapa se escapa por **TERRITORIO** (Tunja). Verificado por
  portafolio: su proceso tiene **una sola fila** y no hay otra fase que lo
  rescate.
- Lo del competidor que se escapa se escapa por **FAMILIA UNSPSC**, y **el
  texto del objeto SÍ coincidía** con el léxico (`ADECUACION`, `CONTRATAR
  OBRAS`, `OBRAS`). El código UNSPSC principal cayó fuera de la familia y eso
  manda sobre el texto.
- **Dos procesos del SENA, en Bogotá, por $1.113.886.483**, que el léxico ya
  había reconocido y la familia de códigos frenó —`SAM-DC-CDM-002-2025` y
  `SAMC-DG-DAF-0001-2025`—, verificados fase por fase: sus tres filas quedan
  fuera de la familia, así que no hay fase que los rescate.

> **Corregido el 2026-12-03: eran tres, son dos.** `SAMC-DC-CEET-043-2025`
> ($418.526.899) **sí lo trae el radar**, por la fase **Pré-Calificación de
> competidores** del mismo portafolio, donde el código **sí** está en familia
> (`codigo_en_familia`) mientras en «Presentación de oferta» y «Clarification
> submission» está fuera.
>
> Esto es más que un ajuste de cifra: **el mismo proceso declara códigos
> distintos en fases distintas**, de modo que la familia UNSPSC no es una
> propiedad del proceso sino de la fila. Cualquier regla que se construya
> sobre la familia tiene que mirar **todas** las fases del portafolio, o
> dirá que algo quedó fuera cuando ya está dentro — que es exactamente el
> error que esta corrección deshace.

---

## 4 · Cruce histórico — los 62 contratos del competidor contra el radar

> **Esta sección se corrigió dos veces el 2026-12-03, y las dos correcciones
> van en la misma dirección: el radar cubre MÁS de lo que yo había dicho, y el
> problema de la familia UNSPSC es MÁS PEQUEÑO.** Las cifras de abajo son las
> definitivas; lo que decía antes y por qué estaba mal queda en §4.4, porque
> una cifra corregida sin el rastro de la corrección se vuelve a repetir.

### 4.1 · Un contrato puede estar cubierto sin que su propia fila lo esté

La primera versión preguntaba, por cada contrato: *¿la fila de este contrato
pasa modalidad, territorio y léxico?* Esa pregunta **no es la que importa**.

El radar no trabaja contrato por contrato: trabaja por **portafolio**, que es
de donde este proyecto hizo salir la identidad del documento. Un mismo proceso
publica varias filas —una por fase— y **basta que UNA de ellas pase los filtros
para que el proceso entre a la cola**. Así que un contrato cuya fila queda
fuera puede estar perfectamente cubierto por otra fase del mismo portafolio.

La llave es `proceso_de_compra` (conjunto de contratos) = `id_del_portafolio`
(conjunto de procesos), y **funciona**: los 15 portafolios buscados existen los
15 en el conjunto de procesos. No es el `proceso_de_compra` → `id_del_proceso`
que ya se había medido y no junta.

### 4.2 · Todos los contratos

| | n | % | Valor |
|---|---:|---|---:|
| Lo trae por **su propia fila** | 36 | 58,1 % | $ 11.194.640.295 |
| **+** ya entra por **otra fase del mismo portafolio** | **6** | 9,7 % | $ 2.442.144.343 |
| **= CUBIERTOS** | **42** | **67,7 % (42 de 62)** | **$ 13.636.784.638** |
| ✘ familia UNSPSC | 16 | 25,8 % | $ 2.997.629.329 |
| ✘ modalidad | 2 | 3,2 % | $ 3.563.927.475 |
| ✘ territorio | 2 | 3,2 % | $ 58.778.860 |

De las 20 frenadas netas, **7 se recuperarían** si la familia dejara de
excluir: **$2.048.648.989**, firmadas en **2018: 1 · 2020: 1 · 2024: 3 ·
2025: 2**.

### 4.3 · Solo las menores cuantías

| | n | % | Valor |
|---|---:|---|---:|
| Lo trae por **su propia fila** | 25 | 62,5 % | $ 10.419.280.776 |
| **+** ya entra por **otra fase del mismo portafolio** | **6** | 15,0 % | $ 2.442.144.343 |
| **= CUBIERTAS** | **31** | **77,5 % (31 de 40)** | **$ 12.861.425.119** |
| ✘ **familia UNSPSC** | **9** | **22,5 % (9 de 40)** | **$ 2.720.135.107** |
| ✘ modalidad / territorio / léxico | 0 | — | — |

Y de esas 9, hay que separar otra vez lo que se frena de lo que se recupera:

| | n | Valor |
|---|---:|---:|
| Frenadas netas, todas con `codigo_fuera_de_familia` | **9** | $ 2.720.135.107 |
| …que **se recuperarían** si la familia dejara de excluir | **6** | **$ 2.010.648.989** |
| …que **no**, porque el texto tampoco alcanza (`sin_codigo_ni_texto`) | 3 | $ 709.486.118 |

> **El hallazgo, ya en su tamaño real.** Sobre las menores cuantías del
> competidor —la modalidad donde están los tres contratos más grandes de la
> historia de NEG— la familia de códigos UNSPSC sigue siendo **la única causa
> que frena algo**: ni modalidad, ni territorio, ni vocabulario. Pero lo
> **accionable son 6 de 40 (15,0 %), por $2.010.648.989**.
>
> **Y ninguna de las 6 es de 2026**: firmadas en 2020 (1), 2024 (3) y 2025 (2).
> El argumento para soltar la familia se sostiene entero en contratos de 2020 a
> 2025 y **no recupera nada del año en curso**. No lo invalida —son dos mil
> millones reales— pero le quita la urgencia: no es una puerta que se esté
> cerrando hoy.
>
> Cinco de los 6 contratos cubiertos por otra fase entran, además, **por la
> fase de manifestación de interés** — que es exactamente la fase que el
> bloque 1 de `docs/territorio-y-visibilidad.md` encontró en el 31 % de las
> menores cuantías vivas. Las dos mediciones se sostienen entre sí.

### 4.4 · Lo que decía antes, y por qué estaba mal

Dos errores, los dos míos, los dos corregidos arriba:

1. **Conté por fila de contrato en vez de por portafolio**, así que di por
   «no traídos» 6 contratos que el radar sí tiene por otra fase del mismo
   proceso. Decía **36 de 62 (58,1 %)** cubiertos; son **42 (67,7 %)**. Y
   decía **25 de 40 (62,5 %)** en menores cuantías; son **31 (77,5 %)**.
2. **Confundí «frenado por la familia» con «recuperable si se suelta la
   familia»**. Decía que la familia frenaba **15 de 40 por $5.162.279.450** y
   titulaba que era «la única causa de todo lo que el radar no traería» — lo
   que invitaba a leer esos $5.162 millones como el premio de cambiar la regla.
   El premio real es **$2.010.648.989 en 6 contratos**: las otras las frena el
   léxico igual, o ya están cubiertas.

El reparo del portafolio no lo encontré yo: lo trajo otra sesión del frente, y
lo reproduje contrato por contrato antes de aceptarlo. **El criterio de
reproducir antes de corregir vale en los dos sentidos**: la primera cifra que
esa sesión reportó —«9 de 40 excluidas»— tampoco la pude reproducir hasta que
dio su definición, y resultó ser esta.

Sobre el número de contratos: son **62** y **40** menores cuantías, no las 66 y
41 de una medición previa. La diferencia es **fecha de medición**: el conjunto
de contratos se actualiza. Por eso cada número de acá lleva la suya.

---

## 5 · El sesgo del semáforo — ya estaba corregido

Se aplicó `calcularSemaforo` **tal como está en `main` (v1.1)**. Los tres campos
que estos conjuntos no traen (`tiene_sorteo`, `limitacion_mipyme`,
`requiere_lectura`) van en `false`, **y eso se declara**: ninguno puede fabricar
un rojo, porque el único rojo del motor es por modalidad.

| Población | n | Rojo por `MODALIDAD_SIN_HISTORIAL` |
|---|---:|---|
| Menores cuantías del competidor | 40 | **0,0 % (0 de 40)** |
| Menores cuantías que el radar trae hoy (ventana de 12 meses) | 2.018 | **0,0 % (0 de 2.018)** |

**Cero, y el cero es el hallazgo.** En la **v1.1** la menor cuantía dejó de
cortar en rojo: el corte por `MODALIDAD_SIN_HISTORIAL` solo aplica a modalidades
que no son mínima ni menor cuantía. El sesgo que la pregunta buscaba **se
eliminó en esa versión**, con tres razones medidas, una de ellas que los tres
contratos más grandes de la historia de NEG fueron menores cuantías.

### Pero aparece otro sesgo, y este sí está vivo

Las **2.018** menores cuantías que el radar trae en la ventana salen **todas**
con el mismo resultado: **`amarillo · MENOR_CUANTIA`**. El 100 %.

> **Una bandera que se levanta siempre no distingue nada.** El propio módulo lo
> escribió sobre otro ítem de la misma lista: *«una lista con un ítem que nunca
> se puede llenar enseña a ignorar la lista entera»*. Un amarillo universal es
> la versión inversa del mismo problema.

Contexto de volumen, de la misma corrida: **2.018 de 9.472** menores cuantías
del territorio en la ventana pasan modalidad + territorio + léxico (≈ 8 por día
hábil, coherente con la cadencia ya medida en `docs/radar-estado.md`). Y hay
**603** menores cuantías del territorio **sin fecha de publicación**, fuera de
toda ventana — contadas aparte, no en silencio.

**No se propone cambio.** El criterio es de Giovanny; esto es la medición.

---

## 6 · Lo que esto es, lo que no, y lo que queda abierto

- **ES**: por qué dos cifras verdaderas no coinciden, y qué parte del histórico
  de un competidor real cae dentro de lo que el radar mira hoy.
- **NO ES**: una estimación de lo que NEG habría ganado, ni una propuesta de
  cambio a los filtros o al semáforo. Este script no los toca.
- **SALVEDAD del método**: el cruce histórico clasifica con la categoría y la
  descripción que trae el **contrato**; el radar las lee del **proceso**. Son
  los mismos campos del mismo proceso, pero no se verificó fila por fila que
  coincidan.
- **SALVEDAD de las llaves**: en el lado adjudicado el emparejamiento es por
  nombre corroborado (0 por NIT, 58 por nombre con el NIT confirmado como
  proponente del mismo proceso); en el lado firmado es por
  `documento_proveedor`. Son llaves distintas y la asimetría está declarada.
- **Queda abierto, y no se decide acá:** la **familia de códigos UNSPSC**. Es
  hoy la única causa que frena menores cuantías de un competidor real, y lo
  accionable son **6 contratos por $2.010.648.989** —no los 15 de la primera
  versión—, **ninguno de 2026**. Va al carril de calibración junto con la
  muestra de 100 procesos no traídos y con la medición de ruido de la regla.
- **Salvedad del método, ya cobrada una vez:** contar por fila de contrato en
  vez de por **portafolio** subestima la cobertura del radar. Cualquier
  medición futura de «qué se nos escapa» tiene que juntar por
  `id_del_portafolio`, o volverá a inflar lo perdido.
- **Queda abierto:** cuál de los dos conjuntos manda para el indicador de
  facturación. La misma pregunta tiene dos respuestas que difieren en más del
  doble.
