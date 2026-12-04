# Bitácora de despliegues web (Vercel)

**Separada a propósito de `bitacora-deploys.md`, que es de reglas de Firestore y
la escribe `scripts/deploy-reglas.ps1`.** Esa es una tabla de máquina: el script
anexa su fila con `AppendAllText` al final del archivo, así que cualquier cosa
escrita a mano ahí rompe la fila del siguiente deploy real. Esta es de mano, y
vive aparte por eso.

**SOLO ANEXAR.** Una fila por merge que publique. Las filas no se editan ni se
reordenan: si una fila quedó mal, se anexa otra que lo diga.

**Solo hechos verificados.** Lo que no se pudo comprobar se escribe
**`no verificado`**, nunca en blanco y nunca inferido. Un bundle que no se
observó con los ojos no se deduce del que vino después.

> ⚠ Vercel publica `main`: **mergear es desplegar.** Y cuando dos merges entran
> seguidos, el build del primero puede quedar superado por el del segundo — con
> estado `failure` en el commit del primero y su contenido publicado por el
> build del segundo. Eso se escribe tal cual; no es un fallo del cambio.

---

| # | PR | Commit de merge | Bundle antes | Bundle después | Deploy de Vercel | Qué se verificó, y cómo |
|---|---|---|---|---|---|---|
| 1 | #283 | `c3996a8` | `index-DMPwysY8.js` | **no verificado** — el bundle propio de este deploy no se observó; a los 3 merges seguidos los publicó el build de #298 | `success` 2026-12-03T04:16:46Z | **Antes del merge:** archivos del PR acotados a `src/utils/sigp/` + tests (sin `firestore.rules`, `firebase.json` ni `functions*/`); suite completa **127 archivos / 2393 tests** en verde y `tsc --noEmit` limpio, sobre el merge hecho LOCALMENTE en un worktree aparte. **`vitest.pozo.config.ts`** revisado: config separada, no toca `vitest.config.ts` ni `package.json`, y `pozo-vivo.pozo.ts` —que sí sale a la red— no entra a la suite principal porque no coincide con `*.test.ts`. **Después:** ver fila 3 (la frase corregida de este PR se verificó en el bundle de #298) |
| 2 | #284 | `b7f6418` | `index-DMPwysY8.js` | **no aplica** — este build no llegó a publicar | **`failure`** 2026-12-03T04:17:32Z, superado por el build de #298 el mismo segundo | **Antes:** PR de solo `docs/` (cero `src/`), sin enlaces Markdown que pudieran quedar colgando; suite **127 / 2393** en verde y `tsc` limpio sobre el merge local. **Después:** nada que verificar en el bundle — es un documento. Su contenido quedó en `main` y lo publicó el build de #298 |
| 3 | #298 | `189c250` | `index-DMPwysY8.js` | `index-BdIwMyJN.js` (4.180.719 bytes, +30 sobre la línea base) | `success` 2026-12-03T04:17:32Z | **Antes:** `src/` acotado a `src/utils/sigp/colaEnriquecimiento.ts` + su test; suite **128 / 2427** y `tsc` limpio; árbol `src`+`docs`+`scripts` de `main` **byte-idéntico** (`6b58e0e3…`) al que corrió en verde. **Pureza de `colaEnriquecimiento.ts`:** cero imports en todo el archivo, ninguna primitiva de red ni de Firestore (la única coincidencia textual es la palabra «Firestore» en un comentario que dice que no la usa), y **nadie lo importa** salvo su propio test → no está cableado a ninguna función programada. **En el bundle desplegado:** la frase corregida de `bandejaLicitaciones.ts` (de #283) **presente** —`Ya pasó a fase de presentación de oferta — si la manifestación era requisito, conviene abrirlo y confirmar en el portal`— y la frase vieja —`La manifestación de interés ya cerró`— con **0 ocurrencias**; antes del merge se comprobó la línea base al revés (nueva ausente, vieja presente) para que la verificación significara algo. Y `pendiente de enriquecer`, frase de `colaEnriquecimiento`, con **0 ocurrencias en el bundle**: al no importarlo nada, el tree-shaking lo saca completo — el código del raspador está en `main` y no llega al navegador. **Reglas:** ninguno de los 3 PR tocó archivos de despliegue (diff vacío) y el hash de `firestore.rules` normalizado a LF es idéntico antes y después (`61b4777fb3ea88ad`). Lectura de las reglas de producción en vivo: **no verificado** — no hay sesión de firebase-tools en el equipo (`No authorized accounts`) y la llave de lectura no está en su ruta |
| 4 | #296 | `dd9435ae` | `index-BdIwMyJN.js` | `index-i3JFrcN0.js` (4.180.838 bytes, +119) | `success` 2026-12-03T04:26:49Z | **Antes:** `src/` acotado a `src/utils/sigp/` + `src/pages/licitaciones/` (condición ampliada a los componentes de UI de licitaciones); sin reglas, `firebase.json` ni `functions*/`; suite **128 / 2429** y `tsc` limpio sobre el merge local; diff del merge contra `main` exactamente **+59 / −1 en 3 archivos**. Nota de método: el diff de dos puntos (`main..rama`) mostraba falsamente la reversión de documentos de #298 por ser la rama anterior a ese merge — se verificó con el de **tres puntos** (`main...rama`), que es el de la base de fusión. **En el bundle desplegado:** la cita **presente y exacta** —`Fuente: PORTAL DE DATOS ABIERTOS - SECOPII`— y el caso «fecha no disponible» **declarado en los tres lugares**: el chip de la fila (`sin fecha en el origen`), su tooltip (`El origen no trae ninguna fecha utilizable…`) y el aviso de la sección (`el origen no trae ninguna fecha` + `Sin reloj que marque urgencia`) |
