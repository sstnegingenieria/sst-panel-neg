/**
 * Build del codebase `radar`.
 *
 * Empaqueta `src/index.ts` —y con él la lógica TypeScript compartida de
 * `../src/utils/sigp/` y `../src/types/sigp/`— en un único `lib/index.js` CJS.
 *
 * ── POR QUÉ UN BUNDLE Y NO UN PORT A CJS ────────────────────────────────────
 * La alternativa era copiar 1.500 líneas de criterio a JavaScript y sostener
 * un test de equivalencia entre las dos copias. Eso es «dos nacimientos» del
 * mismo criterio, que es justo lo que el bloque A.2b vino a eliminar: el
 * léxico, las clases y la cadena de fechas cambiaron tres veces en dos días, y
 * mantener dos copias de eso es el defecto esperándonos. Con el bundle hay UNA
 * implementación: la del repo, la que corren los tests.
 *
 * ── GARANTÍA PARA EL OTRO CODEBASE ──────────────────────────────────────────
 * Este build NO corre cuando se despliega `functions` (codebase `default`): el
 * `predeploy` vive DENTRO de la entrada `radar` de `firebase.json`, y el CLI
 * resuelve los hooks por codebase (verificado en
 * `lib/deploy/lifecycleHooks.js` de firebase-tools 15.22.4). `firebase deploy
 * --only functions:default` no toca nada de acá.
 *
 * El `typecheck` corre ANTES del bundle (ver el script `build`): esbuild NO
 * verifica tipos, así que sin ese paso un error de tipos se desplegaría.
 */
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/*
 * ── QUIÉN ENTRÓ AL BUNDLE (metafile, opcional) ──────────────────────────────
 * esbuild sabe exactamente qué archivos empaquetó. Esa lista es la única
 * respuesta no-podrida a «qué código se despliega de verdad»: este bundle
 * arrastra lógica de `../src/`, y una lista escrita a mano envejece en silencio
 * en cuanto alguien agrega un import —el mismo defecto que un número tecleado
 * que nadie verifica—.
 *
 * Se escribe SOLO si quien llama lo pide por `RADAR_METAFILE`, con la ruta
 * destino. Un `npm run build` normal no produce nada extra y `lib/index.js`
 * queda byte-idéntico: el metafile no cambia la compilación, solo se devuelve
 * aparte. Lo que se sube a Functions no se entera de esta opción.
 */
const rutaMetafile = process.env.RADAR_METAFILE

const resultado = await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  metafile: Boolean(rutaMetafile),
  // Las dependencias del runtime de Functions NO se empaquetan: las instala
  // Google desde el package.json desplegado.
  external: Object.keys(pkg.dependencies),
})

if (rutaMetafile) {
  writeFileSync(rutaMetafile, JSON.stringify(resultado.metafile))
  console.log(`metafile: ${rutaMetafile}`)
}

// Lo que se despliega es ESTA carpeta, cuyo `package.json` ya apunta a
// `lib/index.js` y declara las dependencias del runtime. No se genera un
// segundo package.json dentro de `lib/`: dos manifiestos para el mismo
// artefacto son dos cosas que pueden divergir.
console.log('listo: lib/index.js')
