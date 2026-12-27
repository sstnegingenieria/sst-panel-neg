# Criterios de entrega — módulo de Licitaciones

**La lista y el orden los fijó Giovanny. No se agrega ni se quita nada acá.**
Si algo falta, se discute y se cambia este documento; no se mete por la puerta
de atrás de un resumen.

**Desde el 3-dic-2026, la línea fija de cada resumen de trabajo se reporta
contra este documento.** Cada punto lleva escrito **cómo se verifica que está
hecho** — porque «listo» sin criterio de verificación es una opinión.

---

## Entrega

Los puntos **4, 5 y 6 van en paralelo**. El **instructivo (8) va después de
ellos**: no se escribe un instructivo de algo que todavía se está moviendo.

### 1 · Bandera encendida

`sigp_licitaciones_enabled` en `true` en Remote Config.

**Cómo se verifica:** el parámetro en `true` en la consola de Firebase **y** un
usuario con rol de licitaciones viendo el ítem en el sidebar en producción. Las
dos cosas: el flag encendido con la UI rota no es la bandera encendida.
Reversión documentada (a `false` + Publicar) antes de encenderla.

### 2 · Cita de fuente

El texto exacto del portal, visible en la pantalla del radar.

**Cómo se verifica:** la cadena `Fuente: PORTAL DE DATOS ABIERTOS - SECOPII`
**presente en el bundle desplegado**, no en el código. Hay un test que la fija
al byte para que un «mejoramos la redacción» no devuelva el incumplimiento.

### 3 · Actos de datos (1a, 1b, 3b, 1c)

**Cómo se verifica:** cada acto con su corrida registrada, su conteo
antes/después leído de producción y su post-verificación. El 1c (recálculo del
semáforo a **v1.2**) se verifica además con el conteo por `semaforo_version`:
**cero documentos en `v1.0` y en `v1.1`**.

> **Cambio del 6-dic-2026, decidido por Giovanny.** Este criterio decía «a
> v1.1 … cero documentos en `v1.0`». La v1.2 entró a `main` el 6-dic (#312), y
> con ella la versión vigente del criterio del semáforo pasó a ser v1.2: dejar
> el texto viejo habría dado por verificado un 1c que deja ~111 documentos en
> v1.1. Se cambia acá, en el documento, y no por la puerta de atrás de un
> resumen.

> ⏸ **El 1c no se corre antes del despliegue.** El semáforo lo calcula código
> que vive en el bundle del radar: si 1c sella documentos en v1.2 mientras la
> función desplegada sigue clasificando con v1.1, la corrida siguiente vuelve
> a escribir v1.1 y queda media colección en cada versión. La compuerta está
> en `docs/sesion-propietario.md`, acto 4.d.

### 4 · Badge de procesos sin revisar, con antigüedad

Contador en el sidebar, y que diga desde cuándo esperan.

**Cómo se verifica:** el badge con el número correcto contra un conteo
independiente de la colección, y la antigüedad **derivada del dato** (no una
constante). En producción, con el flag encendido.

### 5 · Cambio A

**Cómo se verifica:** según su propia definición, que vive en el documento del
cambio: **`cambio-a-asignacion.md`, capítulo 9** (escrito el 26-dic-2026; hasta
entonces la única mención de «Cambio A» en el repositorio era este criterio).

> Esta línea solo LLENA el enlace que el propio criterio dejó pendiente — no
> agrega, quita ni reinterpreta ningún punto. La definición del cambio vive en
> su documento, como este criterio manda; acá únicamente se dice dónde está.

### 6 · Obligación en `manifestada`

**BLOQUEADO — y lo que estaba bloqueado ya se decidió.** Umbral y destinatarios
los aprobó Giovanny el 3-dic-2026: a **3 días hábiles** del cierre se avisa a
`gerencia_general` y `admin`; a **1 día hábil** escala a
`gerencia_administrativa`; destinatarios por **rol**, no por UID. Queda
bloqueado el diseño en revisión (pausa y OK antes de construir).

> ⚠ El nombre del punto dice `manifestada`, pero la vigilancia **no puede
> colgar de ese estado**: CATAM se quedó en `detectada` con la manifestación ya
> hecha por fuera del panel. Vigila **todo proceso en estado no terminal con
> cierre cercano**.

**Cómo se verifica:** un proceso de prueba en el emulador que cruza el umbral y
genera el aviso; que el aviso **no se apague con «visto»** sino solo con un
movimiento con nombre (presentar, o descartar con motivo y autor); y que el
destinatario se resuelva por rol —probado cambiando la persona del rol sin
tocar el aviso—. Más el criterio de lectura del punto siguiente.

### 7 · Formulario «Nueva licitación» probado de punta a punta en el emulador, sin gastar consecutivos reales

**Cómo se verifica:** la corrida completa en el emulador, y **el contador de
consecutivos de producción sin moverse** — leído antes y después. Esa es la
prueba, no la ausencia de errores en pantalla.

### 8 · Instructivo

Va **después** de 4, 5 y 6.

**Cómo se verifica:** alguien del área ejecuta el flujo completo siguiendo solo
el instructivo, sin preguntar. Y se presenta **por lo que el área gana, nunca
como respuesta a una falla** — el reencuadre del 3-dic lo refuerza: la falla no
estaba ahí.

### 9 · Verificación después de la entrega

**N días hábiles después de la entrega. N pendiente de confirmar; la propuesta
es 10 días hábiles.**

**Cómo se verifica:** a los N días hábiles, una lectura de producción que
responda si el módulo se usó —procesos revisados, avisos atendidos, decisiones
registradas— y no si «funciona». Con **N fijado por adelantado**, no a criterio
posterior: medir antes de que el plazo se cumpla produce un dato falso en
dirección alarmante (lección 3 de `lecciones-de-medicion.md`).

---

## Calibración — carril paralelo

No bloquea la entrega. Mide si el radar está mirando donde debe.

- **Muestra de 100 procesos no traídos.** Verificación: los 100 revisados uno
  por uno con su causa (léxico, modalidad, territorio) y el veredicto humano al
  lado, para poder decir cuántos *debieron* llegar.
- **Motivo de descarte «nunca debió llegar».** Verificación: el motivo
  disponible en el modal de descarte y su conteo visible — es la medida del
  ruido que el léxico deja pasar.
- **Medición del competidor.** Verificación: script reproducible, sin
  credenciales, con denominador al lado de cada porcentaje
  (`scripts/sigp/medir-competidor.mjs`, PR #299).
- **Corrección del importador en el caso `MANIFESTAR`.** Verificación: resuelto
  **con Karen**, no por inferencia. Hoy 8 filas dicen `manifestada` cuando su
  propia observación dice que faltaba manifestar
  (`docs/lo-que-el-registro-no-sabe.md` §2).

---

## Indicadores (decisión de Giovanny, 3-dic-2026)

- Principal: facturación de contratos firmados en el año calendario (`jbjy-vk9h`, `valor_del_contrato`, `fecha_de_firma`), con el mismo conjunto para NEG y para el competidor.
- Siempre al lado: contratos ganados y procesos presentados. Nunca se muestra la facturación sola.
- El radar no trae procesos de menos de $20M. Los que superan el piso no se penalizan por su tamaño: el semáforo no tiene banda de presupuesto.
- La ubicación fuera de la zona de operación y el riesgo de limitación territorial MiPyme se muestran en la fila; no se filtran.
- La tasa de éxito no es el indicador principal, porque se puede mejorar presentando menos.

---

## Fuera de la entrega

