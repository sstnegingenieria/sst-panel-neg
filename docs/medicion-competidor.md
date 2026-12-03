# Medición del competidor — qué gana, con qué tasa, y cuánto lo vería el radar

> **Qué es esto.** La tercera pata de la calibración del radar
> (`docs/criterios-entrega-licitaciones.md`, carril paralelo). Mide a un
> competidor real contra el universo de ingesta y el léxico que el radar usa
> HOY, para saber si el filtro está bien calibrado — no para estimar lo que NEG
> habría ganado.
>
> **Cuenta usada: ninguna.** Solo lectura de los conjuntos públicos de
> `datos.gov.co` por HTTP anónimo. Recalculable como el pozo vivo: el resultado
> cambia con la fuente, no con un archivo guardado.
>
> ```
> node <vite-node> scripts/sigp/medir-competidor.mjs --nit <solo-digitos>
> ```

**Medido el 2026-12-02.** Ventana declarada: **2025-12-03 → 2026-12-03** (12 meses).
Léxico del radar: **v1.1** (43 términos, 1 negativo).
Universo de ingesta: **4 modalidades** · territorio **Distrito Capital de Bogotá + Cundinamarca**.

---

## 0 · Identidad — confirmar ANTES de leer cualquier cifra

> **Este documento no nombra al competidor ni escribe su NIT.** El script
> tampoco: el NIT entra por `--nit` en la línea de comandos y el informe rotula
> «el competidor». Así la medición queda en el repo sin dejar escrito a quién se
> midió. La razón social y el NIT se entregaron aparte, para que Giovanny
> confirmara la empresa antes de leer cualquier cifra.

| | |
|---|---|
| **Formato de NIT que coincidió** | **9 dígitos, sin puntos y SIN dígito de verificación** |
| Formato que NO coincidió | el de 10 dígitos (con dígito de verificación) → **cero filas en los dos conjuntos** |
| Grafías de la razón social en la fuente | **1** (325 filas como proponente) |

> ⚠ **Nada de lo que sigue vale si no es la empresa correcta.** Existen en la
> fuente varias razones sociales parecidas y distintas, cada una con NIT propio.
> La identidad de acá se estableció **por el NIT**, no por parecido de nombre:
> ver el punto 1.

---

## 1 · La asimetría de los dos conjuntos — el hallazgo que casi produjo un cero falso

El primer conteo por NIT dio **0 adjudicaciones**. Era falso, y la fuente explica por qué:

| | |
|---|---|
| Filas adjudicadas en todo el conjunto `p6dx-8zbt` | **541.053** |
| De ellas, **sin NIT del adjudicado** (`'No Definido'`) | **52,7 % (285.059 de 541.053)** |

**`nit_del_proveedor_adjudicado` no es una llave confiable.** En el conjunto de
proponentes (`hgi6-6wh3`) el NIT sí viene lleno; en el de adjudicaciones está
vacío en más de la mitad de las filas. Un conteo de adjudicaciones hecho solo
por NIT puede devolver cero para una empresa que gana decenas de procesos — y
un cero falso es el peor resultado posible de una medición.

**Cómo se resolvió, sin tirar la medición y sin inventarla:** el lado de las
adjudicaciones se empareja por **NOMBRE** (derivado del NIT, nunca tecleado) y
**cada emparejamiento se corrobora proceso por proceso** contra el NIT en el
conjunto de proponentes.

| Paso | Resultado |
|---|---|
| Grafías del nombre derivadas del NIT (proponentes) | 1 |
| Adjudicaciones que empatan ese nombre (todas con `nit = 'No Definido'`) | **59** |
| De ellas, **corroboradas** (el NIT figura como proponente del mismo proceso) | **98,3 % (58 de 59)** |
| **Sin corroborar → no se cuentan en nada** | 1 |

Esta asimetría **se declara en toda cifra de abajo**: el lado de proponentes va
por NIT, el de adjudicaciones por nombre corroborado. No son la misma llave.

---

## 2 · Qué significa «proponente» — verificado, no asumido

Sobre 31 procesos del competidor:

| Contador | Valor |
|---|---|
| Filas en «Proponentes por Proceso» | **1.239** |
| `respuestas_al_procedimiento` (suma) | **1.190** |
| `proveedores_unicos_con` (suma) | **1.190** |
| `proveedores_que_manifestaron` (suma) | **0** |

**Una fila de proponente es una OFERTA PRESENTADA**, no una manifestación de
interés. Por eso la tasa del punto 4 es *presentados contra ganados* y se puede
llamar así.

---

## 3 · Punto 1 · Procesos adjudicados en la ventana

| | |
|---|---|
| Adjudicados en todo el histórico (corroborados) | **58** |
| De ellos sin fecha de adjudicación | **0** |
| **En la ventana 2025-12-03 → 2026-12-03** | **7** |
| **Valor adjudicado agregado en la ventana** | **$ 3.361.228.906** |
| De ellos sin cifra de valor | 0 |

### Por modalidad

| Modalidad | n | Valor | ¿Universo del radar? |
|---|---:|---:|---|
| Selección Abreviada de Menor Cuantía | 6 | $ 3.209.154.202 | ✔ dentro |
| Mínima cuantía | 1 | $ 152.074.704 | ✔ dentro |

**Las 7 están dentro de las 4 modalidades que el radar ingiere.** Ninguna quedó fuera por modalidad.

### Por territorio

| Departamento de la entidad | n | Valor | ¿Territorio NEG? |
|---|---:|---:|---|
| Distrito Capital de Bogotá | 6 | $ 2.806.588.862 | ✔ dentro |
| Cundinamarca | 1 | $ 554.640.044 | ✔ dentro |

**Las 7 están dentro del territorio de `esTerritorioNeg`.** Ninguna quedó fuera por territorio.

### Por entidad

| Entidad | n | Valor |
|---|---:|---:|
| SENA DIRECCION GENERAL | 2 | $ 564.986.289 |
| ARMADA NACIONAL BASE NAVAL No. 6 ARC BOGOTA | 1 | $ 1.335.391.899 |
| SENA DISTRITO CAPITAL GRUPO DE APOYO ADMINISTRATIVO - CGI | 1 | $ 700.974.898 |
| ESM COMANDO AEREO DE COMBATE NO 1 | 1 | $ 554.640.044 |
| INRAVISIÓN | 1 | $ 129.121.740 |
| ARCHIVO GENERAL DE LA NACION | 1 | $ 76.114.036 |

Seis entidades, cuatro de ellas públicas del sector defensa/formación. **El SENA
aparece en 3 de los 7** (dos direcciones distintas), por $ 1.265.961.187.

---

## 4 · Punto 2 · Tasa de conversión — y el reloj con el que se mide

El conjunto abierto de ofertas por proponente **sí existe** (`hgi6-6wh3`), así
que la tasa se mide y no se estima.

**Pero los dos conjuntos usan relojes distintos:** proponentes fecha por
PUBLICACIÓN del proceso, adjudicaciones por FECHA DE ADJUDICACIÓN. Una tasa que
ponga *ganados-por-adjudicación* sobre *presentados-por-publicación* mezcla dos
cohortes. La tasa buena se mide sobre **una sola cohorte**:

| Cohorte: procesos PUBLICADOS en la ventana donde presentó oferta | |
|---|---|
| Se presentó (denominador) | **31 procesos** |
| De esos, los que ganó | **6** |
| De esos, sin adjudicación a su nombre | **25** |
| **TASA** | **19,4 % (6 de 31)** |

Los 25 **mezclan los que perdió con los que todavía no tienen desenlace
publicado**: la fuente no distingue «perdió» de «aún no se resuelve». Por eso
19,4 % es un **piso** de la tasa de éxito, no el número exacto.

*Conteo alterno, con el reloj de la adjudicación (no comparable con el de
arriba):* 7 adjudicados con fecha en la ventana, de los cuales 85,7 % (6 de 7)
también figuran como proponentes publicados en la ventana. El que falta se
publicó antes de la ventana y se adjudicó dentro — **diferencia de reloj, no
hueco de cobertura**.

### ⚠ Todo lo de arriba es un PISO, no un total

- **Consorcios y uniones temporales** llevan NIT `'No Definido'` en los dos
  conjuntos y **no listan a sus miembros**. Lo que este competidor haya
  presentado o ganado en consorcio **no está acá**.
- La **corroboración** depende de la cobertura por años del conjunto de
  proponentes: una adjudicación anterior a los años que ese conjunto cubre no se
  puede corroborar y queda fuera.

---

## 5 · Punto 3 · El cruce — ¿cuántos habría traído el radar de NEG?

**LO HABRÍA TRAÍDO: 71,4 % (5 de 7)**

Causa principal de los que no, por la precedencia real del radar
(modalidad → territorio → léxico; la consulta de ingesta filtra las dos primeras):

| Causa | n | Valor |
|---|---|---:|
| modalidad excluida | **0** — ninguna | — |
| territorio | **0** — ninguna | — |
| **léxico** | **28,6 % (2 de 7)** | **$ 1.113.886.483** |

> **El filtro que falla es UNO solo, y es el léxico.** Ni la modalidad ni el
> territorio dejaron fuera nada de lo que este competidor ganó. Eso es una
> noticia buena sobre el universo de ingesta y un dato duro para la calibración
> del vocabulario.

### La lista concreta, proceso por proceso

| | Referencia | Entidad | Territorio | Valor | Adjudicado | Señal del léxico |
|---|---|---|---|---:|---|---|
| ✔ | `INRA-SAMC-002-2026` | INRAVISIÓN | Bogotá | $ 129.121.740 | 2026-07-28 | `codigo_en_familia` · INFRAESTRUCTURA FISICA, EJECUCION OBRAS, CORRECTIVO INFRAESTRUCTURA, OBRAS, ACTIVIDADES MANTENIMIENTO, EDIFICIO |
| ✔ | `0118-ARC-CBNL06-2026` | ARMADA NACIONAL BASE NAVAL No. 6 | Bogotá | $ 1.335.391.899 | 2026-07-10 | `codigo_en_familia` · ningún término |
| ✔ | `008-MDN-CGFM-DIGSA-FAC-JEFSA-CACOM1-ESM11782-2026` | ESM COMANDO AEREO DE COMBATE NO 1 | Cundinamarca / Puerto Salgar | $ 554.640.044 | 2026-06-23 | `codigo_en_familia` · ningún término |
| ✔ | `SAMC-002-2026` | ARCHIVO GENERAL DE LA NACION | Bogotá | $ 76.114.036 | 2026-06-17 | `codigo_en_familia` · PREVENTIVOS CORRECTIVOS, MANTENIMIENTOS PREVENTIVOS, MANTENIMIENTOS, PREVENTIVOS |
| ✔ | `MC-DG-DAF-005-2026` | SENA DIRECCION GENERAL | Bogotá | $ 152.074.704 | 2026-04-27 | `codigo_en_familia` · CUBIERTAS, IMPERMEABILIZACION, EDIFICIO |
| **✘ léxico** | `SAM-DC-CDM-002-2025` | SENA DISTRITO CAPITAL GRUPO DE APOYO ADMINISTRATIVO - CGI | Bogotá | **$ 700.974.898** | 2025-12-29 | `codigo_fuera_de_familia` · CONTRATAR ADECUACION, ADECUACION |
| **✘ léxico** | `SAMC-DG-DAF-0001-2025` | SENA DIRECCION GENERAL | Bogotá | **$ 412.911.585** | 2025-12-15 | `codigo_fuera_de_familia` · ADECUACION, OBRAS, CONTRATAR OBRAS |

**Los dos que se escapan tienen el mismo patrón, y no es casual:** ambos son del
SENA, ambos de diciembre de 2025, ambos dicen **«ADECUACIÓN»** y en los dos la
señal es **`codigo_fuera_de_familia`** — el texto SÍ trae términos del léxico
(`ADECUACION`, `OBRAS`, `CONTRATAR OBRAS`), pero el código UNSPSC principal del
proceso cae fuera de la familia que el radar acepta, y eso manda.

Eso es un insumo concreto para el carril de calibración: **no falta vocabulario,
sobra estrechez en la familia de códigos** — o el texto debería poder rescatar
un proceso cuyo código queda fuera. La decisión es de criterio, no de código, y
no se toma en este documento.

---

## 6 · Lo que esto es y lo que no

- **ES**: qué tanto del negocio ganado por un competidor real cae dentro de lo
  que el radar mira hoy, y por qué queda afuera lo que queda afuera.
- **NO ES**: una estimación de lo que NEG habría ganado. Que el radar lo traiga
  no dice que NEG pueda, quiera o deba presentarse.
- **NO ES** un total: es un piso, por los consorcios y por la cobertura del
  conjunto de proponentes.

---

## 7 · Lo que queda abierto

1. **La familia de códigos UNSPSC del radar**, contra los 2 casos de arriba
   ($ 1.113.886.483 en la ventana). Va al carril de calibración junto con la
   muestra de 100 procesos no traídos.
2. **El 52,7 % sin NIT del adjudicado** no es un problema de este competidor: es
   del conjunto. Cualquier medición futura por NIT en el lado de adjudicaciones
   tiene que emparejar por nombre y corroborar, o declarar el piso.
3. **Los consorcios siguen invisibles.** No hay forma de verlos en la fuente
   abierta; si alguna vez importa, hay que decir que no se puede y no estimarlo.
