# Lo que el registro del área no puede mostrar de sí mismo

**Medición, 3 de diciembre de 2026.** Sobre los **372 procesos migrados** del
registro histórico de licitaciones (formato CM-FT-CPG-26), leídos de los tres
libros de Excel originales con el mismo parser puro que produjo los documentos
de `licitaciones`.

Reproducible, sin credenciales y sin red:

```
npx vite-node scripts/sigp/medir-manifestadas.mjs
```

---

## 0 · El encuadre, que es parte del resultado

Esto **no mide una pérdida**. Mide el tamaño de lo que hoy no se sabe, que es
distinto y normalmente es suficiente. Y cuando la medición dice que ni eso se
puede afirmar, lo dice.

El registro del área es **la línea base del estado actual: cómo se gestionan
las licitaciones sin panel.** Se conoció para eso. No hay en este documento
—ni debe haber en los que se deriven de él— ninguna cifra presentada como costo
imputable a nadie.

---

## 1 · La pregunta

¿Cuántos procesos llegaron a `manifestada` y nunca alcanzaron `presentada`?
En el corte que se vio: **16 manifestadas contra 4 presentadas.** Si el número
fuera real y significativo, dejaría de ser un caso y pasaría a ser la medida de
lo que el área deja sobre la mesa.

La medición reproduce el corte exacto —16 y 4— y después lo **desarma**. Las
tres razones están abajo, en orden de peso.

---

## 2 · Primera salvedad: `manifestada` no significa lo que parece

En los migrados, `manifestada` **no es un acto del panel**: es el cubo donde
cayó un valor crudo de la hoja de cálculo. El mapa está en
[`importarLicitaciones.ts`](../src/utils/sigp/importarLicitaciones.ts), y la
composición medida del cubo es esta:

| crudo en la hoja | → estado del panel | filas | observación de la misma fila |
|---|---|---:|---|
| `MANIFESTADO` | `manifestada` | 8 | `SORTEO` en las 8 |
| `SUSCRITO` | `manifestada` | 8 | `MANIFESTAR` en las 8 |

Las dos mitades dicen cosas **opuestas**:

- Las 8 de `MANIFESTADO` sí manifestaron interés y la anotación dice que lo
  siguiente era el **sorteo**.
- Las 8 de `SUSCRITO` tienen como acción pendiente, escrita por el área en su
  propia columna de observación, **`MANIFESTAR`** — es decir, **todavía no
  habían manifestado**. Es una tarea por hacer, no un paso dado.

Y hay un defecto de mapeo que esto destapa: el crudo `MANIFESTAR` **como
ESTADO** se mapea a `en_preparacion` (correcto), pero el mismo contenido
semántico escrito en la columna **OBSERVACIÓN**, con `SUSCRITO` en estado, cae
en `manifestada`. El mismo hecho aterriza en dos estados distintos según en qué
columna lo tecleó el área.

> **Conclusión parcial: `manifestada` sobre los migrados no sostiene la lectura
> «manifestó interés y no presentó». La mitad del cubo no había manifestado.**

---

## 3 · Segunda salvedad: el denominador del comparador está mal

«4 presentadas» compara el cubo contra **un** estado. Pero el propio importador
declara que *presentado* son **seis** —
[`ESTADOS_PRESENTADO`](../src/utils/sigp/importarLicitaciones.ts): `presentada`,
`adjudicada`, `perdida`, `rechazada`, `revocada`, `desierta`. Se hizo el trabajo
y se entregó; el desenlace vino después.

| | de 372 | |
|---|---:|---:|
| presentados (los seis estados) | **75** | 20,2 % |
| de ellos, `presentada` a secas | 4 | 1,1 % |
| `manifestada` | 16 | 4,3 % |
| `descartada` (con motivo) | 263 | 70,7 % |

La relación real no es 16 contra 4. Es **16 contra 75**.

---

## 4 · Tercera salvedad, y la que cierra el asunto: el plazo no se había cumplido

Las 16 no están repartidas en el histórico. **Las 16 están en una sola hoja y en
una sola ventana de tres semanas**, y la ventana es la última del archivo:

| hoja | filas | rango de cierres | `manifestada` |
|---|---:|---|---:|
| `LICITACIONES EN PROCESO Y PRESE` | 35 | 2026-02-27 → **2026-09-15** | **16** |
| `LICITACIONES LEIDAS Y NO PRESE` | 115 | sin fechas | 0 |
| `2024` | 31 | 2024-11-13 → 2024-12-11 | 0 |
| `2025` | 164 | 2025-02-05 → 2025-12-22 | 0 |
| `PRESENTADAS` (2022) | 27 | 2022-05-31 → 2022-12-21 | 0 |

Y el corte es nítido dentro de la hoja viva: **todo lo que cierra el 18-ago o
antes tiene estado resuelto; todo lo que cierra el 21-ago o después, no.**

**Los archivos se recibieron el 21 de agosto de 2026, 10:31** (y
`PROCESOS 2024 2026.xlsx` trae `ModifiedDate = 2026-08-20 21:22Z`: última
edición la noche anterior).

Los cierres de las 16: 24, 24, 24, 25, 26, 26, 27, 28, 31, 31 y 31 de agosto;
1, 2, 7, 8 y 11 de septiembre. **Las 16 cierran DESPUÉS de la fecha de la
foto.** Ninguna podía tener desenlace anotado: su plazo no había llegado cuando
se tomó el archivo.

> **El corte que separa «resuelto» de «sin resolver» no es una conducta del
> área: es la fecha del archivo.**

Las 2025 (164 filas, cierres hasta el 22-dic-2025) están **completamente
resueltas**. Las de 2024 y 2022 también. El registro sí se cierra; lo que no se
había cerrado era lo que todavía estaba en vuelo.

---

## 5 · La respuesta

**El número que se buscaba no existe en estos datos.**

- Procesos que alcanzaron un estado intermedio y **dejaron pasar su plazo** sin
  desenlace registrado: **0 de 372**, en todo el histórico disponible
  (2022, 2024, 2025, 2026).
- Los 16 `manifestada` son **la cola abierta del día de la foto**, con su
  siguiente paso anotado en los 16 casos (8 `SORTEO`, 8 `MANIFESTAR`).
  Anotación presente: **16 de 16**. Ninguno «se quedó ahí callado».
- `motivo_descarte` está en `null` en los 16, pero eso es **por construcción**
  del importador —solo se puebla cuando el estado es `descartada`—, no por
  silencio del área. Contarlo como ausencia sería leer un artefacto del código
  como un hecho del negocio.

### El presupuesto agregado, y por qué NO se usa

Suma de `presupuesto_oficial` de los 16: **$6.827.421.821,64** (16 de 16 con
cifra, ninguna estimada).

**Esta cifra no es una pérdida ni una oportunidad perdida, y no debe aparecer
como ninguna de las dos.** Es el presupuesto de los procesos que estaban en
trámite el día en que se tomó el archivo. Publicarla con el rótulo «lo que el
área deja sobre la mesa» sería inventar el resultado de dieciséis procesos cuyo
plazo no había llegado.

---

## 6 · La lección, que ya estaba escrita

Esto es exactamente la lección 3 de
[`lecciones-de-medicion.md`](lecciones-de-medicion.md), aplicada a un plazo
distinto:

> **Registrar algo como «ausencia» antes de que su plazo se cumpla no produce un
> dato débil: produce un dato falso en dirección alarmante.**

Antes el plazo era el de una prueba. Acá es el del propio registro: las filas no
habían llegado a su fecha de cierre cuando se tomó la foto. El dato falso en
dirección alarmante habría sido **$6.827 millones «sobre la mesa»** — y habría
sido, además, el argumento de una entrega.

Lo que sí se aprende, y es nuevo:

> **Un archivo exportado tiene horizonte, y su horizonte parece un
> comportamiento.** La cola abierta de cualquier registro vivo se ve igual que
> un abandono. Para distinguirlos hay que fechar el archivo, no solo leerlo.

Queda anotado como lección 12 en `lecciones-de-medicion.md`.

---

## 7 · Lo que sí queda, para cuando se pueda medir

La pregunta sigue siendo buena; lo que falta es una ventana en la que el plazo
ya se haya cumplido:

1. **Un corte nuevo del registro**, posterior a septiembre de 2026, permitiría
   preguntar por esas mismas 16 filas con su plazo vencido. Son los datos del
   área, no del panel: se piden, no se raspan.
2. **La medición de verdad es la del panel en servicio.** Con el módulo
   funcionando, `estado` + `revisado_por` + `motivo_descarte` son actos
   fechados, no celdas; «llegó a X y no avanzó» pasa a ser una consulta
   trivial y honesta. Eso es lo que el panel agrega: no un reproche sobre el
   pasado, sino la posibilidad de responder la pregunta.
3. **El defecto de mapeo de `SUSCRITO`** (§2) hay que resolverlo con Karen
   antes del próximo import, no por inferencia: 8 filas hoy dicen
   «manifestada» cuando su propia observación dice que faltaba manifestar.

### Y cómo se presenta

Por lo que el área gana, nunca como respuesta a una falla. Esta medición
refuerza esa regla en vez de debilitarla: **la falla no estaba ahí.** Lo que hay
es un registro en Excel que no puede contestar preguntas sobre sí mismo — y eso
no es un defecto de quien lo lleva, es el límite de la herramienta.
