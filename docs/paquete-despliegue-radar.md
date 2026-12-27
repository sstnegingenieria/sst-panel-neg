# El próximo despliegue del radar — paquete, pasos y checklist

Escrito el 27-dic-2026, con el estado de producción verificado ese mismo día.

Este documento existe porque el radar se despliega poco y cada vez hay que
volver a reconstruir qué va dentro. La bitácora dice qué se desplegó; esto dice
qué FALTA, en qué orden va y qué mirar al día siguiente.

---

## 1. Qué hay en producción AHORA

**El radar está al día.** El último despliegue del codebase `radar` fue el

| cuándo | commit | PRs declarados |
|---|---|---|
| 2026-12-27T19:37:01Z | `5a2ee74` | #331 #346 #347 #348 #349 #350 #352 |

Verificado el 27-dic-2026 después de ese despliegue:

- `5a2ee74` es ancestro de `origin/main` (`11b8ce5`), así que lo desplegado
  está contenido en `main`.
- **Entre `5a2ee74` y `origin/main` no hay un solo commit que toque
  `functions-radar/`, `src/utils/sigp/` ni `src/types/sigp/`** — que es lo que
  ese codebase empaqueta. No hay deuda silenciosa.

> ⚠️ **#331 y #347 YA ESTÁN DESPLEGADOS.** Si alguien los sigue contando como
> pendientes, está leyendo una lista anterior a las 19:37 UTC del 27-dic. La
> columna que no miente es **Commit**, no la de PRs: la teclea quien despliega
> y puede adelantarse al merge (ya pasó el 26-dic, y está anotado en la propia
> bitácora).

---

## 2. Qué falta: dos PRs, un solo despliegue

| PR | qué trae | qué toca | necesita |
|---|---|---|---|
| #353 | el plazo de manifestación sale del dato abierto y en menor cuantía **gobierna** sobre el cierre | `functions-radar/`, `src/utils/sigp/`, UI | funciones + Vercel |
| *(este)* | la frontera se amplía al Caribe y al resto del país con umbral por año; léxico v1.2 con andenes | `src/utils/sigp/`, léxico, UI | funciones + Vercel |

**Van juntos en UN despliegue de funciones.** Los dos tocan el mismo bundle: si
se despliega uno y después el otro, el segundo re-despliega al primero de todos
modos. Separarlos es trabajo doble sin ninguna garantía adicional.

### Lo que este paquete NO necesita

- **Reglas Firestore: ninguna.** Ni un bloque nuevo, ni un índice. Los dos PRs
  escriben en colecciones que ya tienen regla.
- **Semilla del léxico: NO sembrar.** Verificado en producción (solo lectura):
  `configuracion/vocabulario_neg` **no existe**, así que el radar usa el léxico
  EMPAQUETADO en el bundle y v1.2 entra con el despliegue, sin tocar un dato.
  Sembrarlo ahora lo congelaría en Firestore y el próximo cambio de léxico
  pasaría a necesitar una escritura en producción. No hay nada que ganar.
- **Recálculo de documentos existentes: ninguno.** Cada documento conserva la
  versión de léxico y de semáforo con la que se calculó.
- **`SEMAFORO_VERSION` no cambia.** Sigue en `v1.2`.

---

## 3. Pasos exactos, en orden

El orden importa y es **el contrario** al del §16: acá las funciones van
PRIMERO. La razón es que este paquete no cierra ninguna puerta —no hay regla
que restrinja, no hay acceso que se quite— y lo que la UI nueva muestra
(el aviso de MiPymes) se calcula al leer sobre datos que ya están en el
documento. Un bundle nuevo sin UI nueva funciona; una UI que espera datos que
el bundle todavía no escribe, no.

> 🔐 **Sesión personal.** `npx firebase login` con la cuenta NOMINAL de quien
> despliega, y `npx firebase logout` al terminar. La cuenta compartida no queda
> con sesión abierta en ningún equipo. Y esto se corre desde un **clon o
> worktree propio con `main` limpio**, nunca desde el checkout compartido.

**0. Simulacro primero** (no toca nada, se puede correr desde cualquier rama):

```powershell
.\scripts\deploy-funciones.ps1 -Codebase radar -Simulacro
```

**1. Mergear los dos PRs** y actualizar el clon de despliegue:

```powershell
git checkout main; git pull --ff-only
```

**2. Desplegar el codebase `radar`** (y solo ése — `--only functions` a secas
corre también el `default`):

```powershell
.\scripts\deploy-funciones.ps1 -Codebase radar -Pr "#353 #<este>"
```

El script pide el PR, verifica que esté en `main`, aborta si `HEAD != origin/main`
o el árbol está sucio, compara contra lo vivo en producción, y escribe y empuja
la fila de la bitácora él mismo.

**3. Verificar que quedaron las TRES funciones y ninguna más:**

```powershell
npx firebase functions:list --project neg-sst-app
```

Tienen que estar `avisarCierreLicitaciones`, `ingerirRadarSecopManana` e
`ingerirRadarSecopTarde`, las tres `ACTIVE`. Si aparece una cuarta o falta una,
parar ahí.

**4. Vercel** se dispara solo con el merge a `main`. Recargar el panel antes de
mirar nada: una pestaña vieja sigue con el bundle anterior.

**5. Cerrar la sesión de Firebase.**

---

## 4. Lo que va a pasar en la primera corrida — medido, no estimado

Medido en vivo contra el dato abierto el 27-dic-2026, ventana real de 45 días
(12-nov → 27-dic), las 4 modalidades del radar, con el clasificador y las
listas reales del repo (`scripts/simular-zonas.mts`):

| | hoy | ampliado |
|---|---|---|
| filas que pide la consulta | 5.932 | **12.039** (×2,03) |
| páginas de 50.000 | 1 | 1 |
| peticiones HTTP por corrida | 2 | 2 |
| segundos de cosecha | ~4 | **7,3** de 540 (1,3 %) |
| heap de la cosecha | +19 MiB | **+30 MiB** de 512 |
| procesos que entran por semana | 119,5 | **157,9** (+32 %) |

**Cabe de sobra.** `timeoutSeconds: 540` y `memory: '512MiB'` no se acercan a
quedarse cortos: la cosecha usa el 1,3 % del tiempo y el JSON crudo son 29,3
MiB. Lo que no cambia —y sigue siendo lo más pesado de la corrida— es la
lectura del índice de identidad completo de `licitaciones` en lotes de 200.

### La guarda de volumen: por qué NO hace falta `autorizado_manual`

`evaluarVolumen` **aborta la corrida entera** cuando los documentos nuevos
pasan de `MAX_CREADOS_POR_CORRIDA` (200). No recorta: devuelve
`procede: false` y la corrida no hace nada. Así que el número que decide si el
despliegue arranca limpio no es cuántos procesos entran sino cuántos **no
existen todavía y siguen vivos**.

Medido contra el índice de identidad real de producción (489 procesos con
`id_secop`, lectura con la llave de solo lectura):

- de los **1.015** admitidos en la ventana, **1.084 ya vencieron** por su propio
  cierre y el radar no los crea (`naceVencido`);
- quedan **46 vivos**, de los cuales **21 ya están** en producción;
- **nacerían 25**: 2 de la zona principal, 10 de la ampliada, 13 del resto del
  país.

**25 contra un tope de 200: la guarda deja pasar la primera corrida.** No hay
que autorizar un volcado, ni acotar la ventana, ni correr nada a mano.

---

## 5. Checklist del día siguiente

Cinco cosas, en cinco minutos, a la mañana siguiente del despliegue (la corrida
de las 06:30 ya pasó):

1. **Las tres funciones siguen `ACTIVE`** y ninguna con errores:
   `npx firebase functions:list --project neg-sst-app`.
2. **La corrida de las 06:30 terminó**, en los logs de `ingerirRadarSecopManana`:
   que haya una línea de resumen y no un timeout. Mirar `creados` y
   `refrescados`: lo esperado son pocas decenas, no cientos.
3. **No abortó por volumen.** Si en el log aparece *DEMASIADOS DOCUMENTOS
   NUEVOS*, la corrida no hizo nada y hay que decidir (acotar ventana o
   autorizar el volcado) — no es un error del código, es la guarda haciendo su
   trabajo.
4. **Hay procesos del Caribe y del resto del país en la bandeja**, y **ninguno
   de Valle del Cauca ni Santander**. Es la comprobación de que la lista nueva
   llegó viva a producción.
5. **El aviso de MiPymes aparece donde debe**: en un proceso de Boyacá o del
   Caribe por debajo de $511.708.497 sí; en uno de Bogotá no; en uno por encima
   del umbral tampoco.

### Y una cosa que NO se verifica el día siguiente

El **umbral de 2027**. Al 27-dic-2026 no está publicado, así que el código
contesta con el de 2026 y lo dice (`es_del_anio: false`). Colombia Compra
Eficiente publicó el de 2026 a comienzos de marzo; lo razonable es revisarlo en
el primer trimestre de 2027. **Cuando salga, es agregar una línea** a
`UMBRAL_MIPYME_POR_ANIO` — sin migración y sin recálculo. El de 2026 no se
toca: ya es historia, y hay un test que falla si alguien lo cambia.
