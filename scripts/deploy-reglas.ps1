<#
.SYNOPSIS
  UNICO camino para desplegar firestore.rules — y, con -Storage, storage.rules —
  a produccion (neg-sst-app).

.DESCRIPTION
  Existe por el incidente del 26-oct-2026: un deploy desde una rama con base
  vieja PISO el gate SST de asignaciones que llevaba 24 minutos en produccion.
  Un deploy de reglas reemplaza el ruleset COMPLETO: si el archivo local no
  contiene lo que ya esta vivo, el deploy no queda incompleto, BORRA.

  Pasos (cualquier fallo aborta SIN desplegar):
    1. Rama = main, sin cambios sin commit, HEAD == origin/main tras git fetch.
       Una bitacora con lineas SIN COMMITEAR de un deploy anterior tambien
       aborta (el registro no puede quedar en el aire).
    2. Baja el ruleset vigente de prod (cloud.firestore) por la API de reglas.
    3. Normaliza CRLF/LF y compara. Si prod contiene algo que main NUNCA tuvo
       (prod "va adelante"), ABORTA y muestra las lineas.
    4. Lista los commits de reglas MERGEADOS Y SIN DESPLEGAR (lo que va a
       salir en este deploy), muestra el diff local vs prod, exige el numero
       del PR que se despliega (queda en la bitacora; vacio = ABORTA — un
       deploy "sin explicacion" no corre) y exige escribir DESPLEGAR.
    5. firebase deploy --only firestore:rules --project neg-sst-app
    6. Vuelve a bajar prod y verifica byte-identico (normalizado) al local.
    7. Escribe una linea en docs/bitacora-deploys.md (incluye el/los PR) y
       la COMMITEA Y EMPUJA el mismo script — el registro de quien desplego
       que no depende de la memoria de nadie.
  -Simulacro hace 1 a 4 y se detiene (solo lectura).
  -Comparar  solo compara el archivo local con prod y reporta SIN CAMBIOS /
             HAY DIFERENCIAS (solo lectura, sin las compuertas de git ni de
             sesion: sirve desde cualquier rama o worktree, p. ej. en un PR).

  -Storage (cerrada la brecha del 25-nov-2026): el MISMO camino, con las MISMAS
  garantias, para storage.rules. Lo unico que cambia es el blanco:
                  firestore (defecto)        -Storage
    archivo       firestore.rules            storage.rules
    release       cloud.firestore            firebase.storage/neg-sst-app.firebasestorage.app
    deploy        --only firestore:rules     --only storage
    bitacora      docs/bitacora-deploys.md   docs/bitacora-deploys-storage.md
  (el nombre del release de Storage se verifico listando los releases de la
  API de reglas el 07-dic-2026.) Una bitacora sin commitear de CUALQUIERA de
  los dos blancos aborta el arranque de ambos.

  Regla del paso 3: prod debe ser una VERSION ANTERIOR de main (el ruleset
  vigente coincide con firestore.rules en algun commit del historial de HEAD).
  Un diff de lineas "solo en prod" no sirve por si solo: un cambio legitimo de
  una lista de roles tambien deja una linea vieja que main ya no tiene.

.PARAMETER Simulacro
  Hace los pasos 1 a 4 y se detiene. No despliega ni escribe nada en el repo.

.PARAMETER ProdDesde
  SOLO PRUEBAS, y SOLO con -Simulacro: usa este archivo como si fuera el
  ruleset vigente de prod (en vez de bajarlo). Con esto se reproduce, por
  ejemplo, el incidente del 26-oct sin tocar produccion. Tambien se admite
  con -Comparar.

.PARAMETER Storage
  El blanco es storage.rules (release firebase.storage/<bucket>) en vez de
  firestore.rules. Mismas garantias, misma mecanica.

.PARAMETER Comparar
  Modo de SOLO COMPARACION: baja prod, lo compara (normalizado CRLF/LF) con
  el archivo local y termina. Exit 0 = SIN CAMBIOS; exit 4 = HAY DIFERENCIAS
  (muestra si prod va atras o adelante, y el diff). No exige main ni sesion
  de Firebase, no despliega ni escribe nada en el repo.

.PARAMETER LlaveLectura
  SOLO con -Comparar: ruta a la llave de LECTURA (service account de solo
  lectura del modelo de tres llaves) para leer prod sin sesion de
  firebase-tools. El JWT se mintea en memoria; ni la llave ni el token se
  imprimen. Jamas se admite en un deploy (los deploys salen de la sesion de
  una persona).
#>
[CmdletBinding()]
param(
  [switch]$Simulacro,
  [string]$ProdDesde,
  [switch]$Storage,
  [switch]$Comparar,
  [string]$LlaveLectura
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Proyecto = 'neg-sst-app'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RepoRoot

function Abortar([string]$msg) {
  Write-Host ''
  Write-Host "ABORTADO: $msg" -ForegroundColor Red
  Write-Host 'No se desplego nada.' -ForegroundColor Red
  exit 1
}
function Paso([string]$n, [string]$t) { Write-Host ''; Write-Host "[$n] $t" -ForegroundColor Cyan }

# ── utilidades de normalizacion / hash ──────────────────────────────────────
function Normalizar([string]$texto) { return ($texto -replace "`r`n", "`n") }
function Leer-Normalizado([string]$ruta) {
  return Normalizar ([System.IO.File]::ReadAllText($ruta, [System.Text.Encoding]::UTF8))
}
function Hash-Texto([string]$texto) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($texto)
  return ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLower()
}
function Git-Salida([string[]]$argumentos) {
  $r = & git @argumentos
  if ($LASTEXITCODE -ne 0) { Abortar "git $($argumentos -join ' ') fallo (codigo $LASTEXITCODE)." }
  return $r
}

if ($ProdDesde -and -not ($Simulacro -or $Comparar)) { Abortar '-ProdDesde solo se admite junto con -Simulacro o -Comparar (es una semilla de pruebas).' }
if ($Simulacro -and $Comparar) { Abortar '-Simulacro y -Comparar son excluyentes.' }
if ($LlaveLectura -and -not $Comparar) { Abortar '-LlaveLectura solo se admite junto con -Comparar: los deploys (y su simulacro) leen prod con la sesion de la persona.' }
if ($LlaveLectura -and -not (Test-Path $LlaveLectura)) { Abortar "-LlaveLectura: no existe el archivo indicado." }

# ── Blanco del despliegue: lo UNICO que distingue Firestore de Storage ───────
# Releases verificados listando la API de reglas con la llave de lectura
# (07-dic-2026): cloud.firestore y firebase.storage/neg-sst-app.firebasestorage.app.
if ($Storage) {
  $Archivo     = 'storage.rules'
  $Release     = 'firebase.storage/neg-sst-app.firebasestorage.app'
  $DeployOnly  = 'storage'
  $BitacoraRel = 'docs/bitacora-deploys-storage.md'
} else {
  $Archivo     = 'firestore.rules'
  $Release     = 'cloud.firestore'
  $DeployOnly  = 'firestore:rules'
  $BitacoraRel = 'docs/bitacora-deploys.md'
}
# Todas las bitacoras: una sin commitear de CUALQUIER blanco bloquea el arranque.
$BitacorasTodas = @('docs/bitacora-deploys.md', 'docs/bitacora-deploys-storage.md')

Write-Host '=== deploy-reglas.ps1 ===' -ForegroundColor White
Write-Host "Blanco: $Archivo  (release $Release)" -ForegroundColor White
if ($Simulacro) { Write-Host 'MODO SIMULACRO: solo lectura, no se despliega.' -ForegroundColor Yellow }
if ($Comparar) { Write-Host 'MODO COMPARAR: solo lectura, solo compara local vs prod. No se despliega.' -ForegroundColor Yellow }
Write-Host "Repo: $RepoRoot"

# ═══ 1. Estado de git + identidad del desplegador ═══════════════════════════
if ($Comparar) {
  # Comparar no despliega: no exige main ni sesion. Solo informa desde donde
  # se compara, para que la evidencia diga QUE archivo local se uso.
  Paso '1/8' 'Comparar: origen del archivo local (informativo, sin compuertas)'
  $rama = (Git-Salida @('branch', '--show-current') | Out-String).Trim()
  $head = (Git-Salida @('rev-parse', 'HEAD') | Out-String).Trim()
  $commitCorto = $head.Substring(0, 7)
  $suciosArchivo = Git-Salida @('status', '--porcelain', '--', $Archivo)
  Write-Host ("Rama: {0}  HEAD: {1}  {2} {3}" -f $(if ($rama) { $rama } else { '(detached)' }), $commitCorto, $Archivo,
    $(if ($suciosArchivo) { 'CON cambios sin commit (se compara el working tree)' } else { 'sin cambios sin commit' }))
} else {
Paso '1/8' 'Rama, cambios sin commit, HEAD == origin/main y sesion de Firebase'

# Modelo de tres llaves (09-nov-2026): los DESPLIEGUES salen SIEMPRE de la
# sesion autenticada de una PERSONA — jamas de una llave de servicio. Con
# GOOGLE_APPLICATION_CREDENTIALS definida, firebase deploy saldria con esa
# cuenta: se aborta en vez de advertir.
if ($env:GOOGLE_APPLICATION_CREDENTIALS) {
  Abortar ("GOOGLE_APPLICATION_CREDENTIALS esta definida ($env:GOOGLE_APPLICATION_CREDENTIALS).`n" +
    "Los deploys de reglas salen de la sesion de una persona, nunca de una llave de servicio.`n" +
    "QUE HACER: desactiva la variable y usa tu sesion de Firebase:`n" +
    '    $env:GOOGLE_APPLICATION_CREDENTIALS = $null' + "`n" +
    "    npx firebase login   (si no tienes sesion)`n" +
    'y vuelve a correr el script.')
}

# La bitacora registra a la PERSONA (la sesion de Firebase que ejecuta el
# deploy) — no la identidad de git de la maquina.
$loginList = (& npx firebase login:list 2>$null | Out-String)
$quien = ''
if ($loginList -match 'Logged in as\s+(\S+)') { $quien = $Matches[1] }
if (-not $quien) {
  Abortar "no pude determinar la sesion de Firebase (npx firebase login:list). Inicia sesion (npx firebase login) — la bitacora registra a la persona que despliega."
}
Write-Host "Sesion de Firebase: $quien" -ForegroundColor Green
$rama = (Git-Salida @('branch', '--show-current') | Out-String).Trim()
if ($rama -ne 'main') { Abortar "la rama actual es '$rama'; solo se despliega desde main." }

# El registro del deploy anterior no puede quedar en el aire: si la bitacora
# tiene lineas sin commitear (o el archivo quedo sin rastrear), el paso 7 de
# ese deploy no termino — se resuelve ANTES de volver a desplegar. SIN -uno:
# un archivo nuevo sin commitear tambien cuenta.
foreach ($bit in $BitacorasTodas) {
  $bitacoraSucia = Git-Salida @('status', '--porcelain', '--', $bit)
  if ($bitacoraSucia) {
    Abortar ("$bit tiene cambios SIN COMMITEAR de un deploy anterior.`n" +
      "El registro de quien desplego que no depende de la memoria de nadie: commitea y empuja esa linea`n" +
      "(git add $bit && git commit && git push) y vuelve a correr.")
  }
}

# Solo archivos RASTREADOS (un archivo sin rastrear no cambia las reglas).
$sucios = Git-Salida @('status', '--porcelain', '--untracked-files=no')
if ($sucios) { Abortar ("hay cambios sin commit:`n" + ($sucios -join "`n")) }

Write-Host 'git fetch origin ...'
& git fetch origin --quiet
if ($LASTEXITCODE -ne 0) { Abortar 'git fetch origin fallo.' }
$head = (Git-Salida @('rev-parse', 'HEAD') | Out-String).Trim()
$remoto = (Git-Salida @('rev-parse', 'origin/main') | Out-String).Trim()
if ($head -ne $remoto) {
  Abortar "HEAD ($($head.Substring(0,7))) != origin/main ($($remoto.Substring(0,7))). Actualiza main (git pull --ff-only) y vuelve a correr."
}
$commitCorto = $head.Substring(0, 7)
Write-Host "OK: rama main, arbol limpio, HEAD == origin/main ($commitCorto)." -ForegroundColor Green
}

$archivoLocal = Join-Path $RepoRoot $Archivo
if (-not (Test-Path $archivoLocal)) { Abortar "no existe $Archivo en la raiz del repo." }
$localNorm = Leer-Normalizado $archivoLocal
$hashLocal = Hash-Texto $localNorm

# ═══ 2. Ruleset vigente de prod ═════════════════════════════════════════════
$tmp = Join-Path $env:TEMP ("deploy-reglas-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $tmp | Out-Null
$lector = Join-Path $tmp 'leer-ruleset.js'

# Lector de la API de reglas SIN LLAVE (modelo de tres llaves, 09-nov-2026):
# lee el ruleset con la SESION de firebase-tools de la persona — igual que
# los censos. No hay llave que detectar, ni ruta que configurar, ni archivo
# que viva en el disco de nadie: funciona en cualquier maquina con
# `npx firebase login` hecho. (El client_id/secret de abajo son los PUBLICOS
# del CLI de firebase-tools, embebidos en su codigo abierto — no son un
# secreto; la credencial real es el refresh_token de la sesion local.)
# Excepcion UNICA: -Comparar -LlaveLectura <ruta> lee con la llave de LECTURA
# (service account de solo lectura): JWT RS256 minteado en memoria, scope
# firebase.readonly. Ni la llave ni el token se imprimen ni se escriben.
@'
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto')
const [, , salida, release, archivo, llave] = process.argv
const P = 'projects/neg-sst-app'
async function tokenDeSesion() {
  const cfgPath = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json')
  let rt
  try { rt = JSON.parse(fs.readFileSync(cfgPath, 'utf8')).tokens.refresh_token } catch (e) { rt = null }
  if (!rt) throw new Error('sin sesion de firebase-tools — corre: npx firebase login')
  const tok = await (await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt,
      client_id: '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com',
      client_secret: 'j9iVZfS8kkCEFUPaAeJV0sAi' }),
  })).json()
  if (!tok.access_token) throw new Error('la sesion de firebase-tools no refresca — corre: npx firebase login')
  return tok.access_token
}
async function tokenDeLlaveLectura(ruta) {
  const k = JSON.parse(fs.readFileSync(ruta, 'utf8'))
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const ahora = Math.floor(Date.now() / 1000)
  const sinFirma = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: k.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 600 })
  const jwt = sinFirma + '.' + crypto.createSign('RSA-SHA256').update(sinFirma).sign(k.private_key).toString('base64url')
  const tok = await (await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })).json()
  if (!tok.access_token) throw new Error('la llave de lectura no obtuvo token (' + (tok.error || 'sin detalle') + ')')
  return tok.access_token
}
;(async () => {
  const access = llave ? await tokenDeLlaveLectura(llave) : await tokenDeSesion()
  const h = { Authorization: 'Bearer ' + access }
  const rel = await (await fetch('https://firebaserules.googleapis.com/v1/' + P + '/releases/' + release, { headers: h })).json()
  if (!rel.rulesetName) throw new Error('sin release ' + release + ': ' + JSON.stringify(rel).slice(0, 300))
  const rs = await (await fetch('https://firebaserules.googleapis.com/v1/' + rel.rulesetName, { headers: h })).json()
  const f = ((rs.source || {}).files || []).find(x => x.name === archivo)
  if (!f) throw new Error('el ruleset vigente no trae ' + archivo + ' (trae: ' + ((rs.source || {}).files || []).map(x => x.name).join(', ') + ')')
  fs.writeFileSync(salida, f.content, 'utf8')
  console.log(JSON.stringify({ id: rel.rulesetName.split('/').pop(), liberado: rel.updateTime, creado: rs.createTime }))
})().catch(e => { console.error('ERROR: ' + e.message); process.exit(1) })
'@ | Set-Content -Path $lector -Encoding UTF8

function Bajar-Prod([string]$destino) {
  $argsLector = @($lector, $destino, $Release, $Archivo)
  if ($LlaveLectura) { $argsLector += (Resolve-Path $LlaveLectura).Path }
  $json = & node @argsLector
  if ($LASTEXITCODE -ne 0) {
    if ($LlaveLectura) { Abortar 'no pude leer el ruleset vigente de prod con la llave de lectura indicada.' }
    Abortar 'no pude leer el ruleset vigente de prod con tu sesion de firebase-tools (¿npx firebase login?).'
  }
  return ($json | Out-String | ConvertFrom-Json)
}

Paso '2/8' "Ruleset vigente de prod ($Release)"
$archivoProd = Join-Path $tmp 'prod.rules'
if ($ProdDesde) {
  if (-not (Test-Path $ProdDesde)) { Abortar "-ProdDesde: no existe $ProdDesde" }
  Copy-Item $ProdDesde $archivoProd
  $prodAntes = [pscustomobject]@{ id = '(semilla -ProdDesde)'; liberado = '-'; creado = '-' }
  Write-Host "SEMILLA DE PRUEBA: se usa $ProdDesde como si fuera prod." -ForegroundColor Yellow
} else {
  $prodAntes = Bajar-Prod $archivoProd
}
$prodNorm = Leer-Normalizado $archivoProd
$hashProd = Hash-Texto $prodNorm
Write-Host ("Ruleset vigente: {0}  (liberado {1})" -f $prodAntes.id, $prodAntes.liberado)
Write-Host ("sha256 prod  (normalizado): {0}  [{1:N0} bytes]" -f $hashProd.Substring(0, 16), [Text.Encoding]::UTF8.GetByteCount($prodNorm))
Write-Host ("sha256 local (normalizado): {0}  [{1:N0} bytes]" -f $hashLocal.Substring(0, 16), [Text.Encoding]::UTF8.GetByteCount($localNorm))

# ═══ 3. ¿Prod va adelante? ══════════════════════════════════════════════════
Paso '3/8' 'Comparacion: prod debe ser una version ANTERIOR de main'
if ($hashProd -eq $hashLocal) {
  if ($Comparar) {
    Write-Host ("SIN CAMBIOS: prod ({0}) es byte-identico (normalizado CRLF/LF) al {1} local (sha256 {2})." -f $prodAntes.id, $Archivo, $hashLocal.Substring(0, 16)) -ForegroundColor Green
  } else {
    Write-Host "Prod ya es byte-identico (normalizado) al $Archivo local. No hay nada que desplegar." -ForegroundColor Green
  }
  Remove-Item $tmp -Recurse -Force
  exit 0
}

# ¿Algun commit del historial de HEAD tuvo exactamente el archivo que esta vivo?
$coincide = $null
foreach ($c in (Git-Salida @('rev-list', 'HEAD', '--', $Archivo))) {
  $contenido = & git show "${c}:$Archivo"
  if ($LASTEXITCODE -ne 0) { continue }
  if ((Hash-Texto (Normalizar (($contenido -join "`n") + "`n"))) -eq $hashProd) { $coincide = $c; break }
}
if (-not $coincide) {
  # Variante: el archivo termina sin salto final
  foreach ($c in (Git-Salida @('rev-list', 'HEAD', '--', $Archivo))) {
    $contenido = & git show "${c}:$Archivo"
    if ($LASTEXITCODE -ne 0) { continue }
    if ((Hash-Texto (Normalizar ($contenido -join "`n"))) -eq $hashProd) { $coincide = $c; break }
  }
}

if (-not $coincide) {
  Write-Host ''
  Write-Host 'PROD CONTIENE ALGO QUE MAIN NUNCA TUVO (prod va adelante / divergente).' -ForegroundColor Red
  Write-Host 'Este es el caso del incidente del 26-oct: desplegar ahora BORRARIA lo que esta vivo.' -ForegroundColor Red
  # Lineas (no vacias) que estan en prod y en NINGUNA parte del archivo local
  $enLocal = New-Object 'System.Collections.Generic.HashSet[string]'
  foreach ($l in ($localNorm -split "`n")) { [void]$enLocal.Add($l.Trim()) }
  $soloProd = New-Object System.Collections.Generic.List[string]
  $n = 0
  foreach ($l in ($prodNorm -split "`n")) {
    $n++
    $t = $l.Trim()
    if ($t -ne '' -and -not $enLocal.Contains($t)) { $soloProd.Add(("{0,5}: {1}" -f $n, $l)) }
  }
  Write-Host ''
  Write-Host ("Lineas presentes en prod y ausentes del archivo local: {0}" -f $soloProd.Count) -ForegroundColor Red
  $soloProd | Select-Object -First 80 | ForEach-Object { Write-Host "  prod> $_" -ForegroundColor Red }
  if ($soloProd.Count -gt 80) { Write-Host "  ... y $($soloProd.Count - 80) lineas mas." -ForegroundColor Red }
  Write-Host ''
  Write-Host 'Diff completo (- = solo prod, + = solo local):' -ForegroundColor Yellow
  $pn = Join-Path $tmp 'prod.norm.rules'; $ln = Join-Path $tmp 'local.norm.rules'
  [System.IO.File]::WriteAllText($pn, $prodNorm, (New-Object System.Text.UTF8Encoding($false)))
  [System.IO.File]::WriteAllText($ln, $localNorm, (New-Object System.Text.UTF8Encoding($false)))
  & git --no-pager diff --no-index --no-color --stat -- $pn $ln
  Remove-Item $tmp -Recurse -Force
  if ($Comparar) {
    Write-Host ''
    Write-Host "HAY DIFERENCIAS: prod NO es ninguna version de $Archivo en el historial de HEAD (prod va adelante / divergente)." -ForegroundColor Red
    exit 4
  }
  Abortar 'prod no es una version anterior de main. Resuelve primero que bloques son de quien (reunificar en main) y vuelve a correr.'
}
$infoCommit = (Git-Salida @('log', '-1', '--format=%h %cI %s', $coincide) | Out-String).Trim()
Write-Host "OK: el ruleset vigente es el $Archivo de main en el commit: $infoCommit" -ForegroundColor Green
Write-Host '(prod esta ATRAS de main; desplegar solo agrega lo que main ya tiene)' -ForegroundColor Green

# ¿QUE va a salir? Los commits de reglas mergeados y sin desplegar. Si hay mas
# de uno, probablemente otro frente mergeo y no desplego: este deploy se lleva
# SUS bloques tambien — el operador tiene que reconocer cada linea o cancelar.
$pendientes = @(Git-Salida @('log', '--format=%h %cI %an %s', "$coincide..HEAD", '--', $Archivo))
Write-Host ''
Write-Host ("Commits de reglas mergeados y SIN desplegar (van TODOS en este deploy): {0}" -f $pendientes.Count) -ForegroundColor Yellow
$pendientes | ForEach-Object { Write-Host "  $_" }
if ($pendientes.Count -gt 1) {
  Write-Host 'ATENCION: hay MAS de un cambio de reglas pendiente — alguien mergeo y no desplego.' -ForegroundColor Red
  Write-Host 'Si alguno de esos commits no es tuyo, cancela y coordina con ese frente antes de desplegar.' -ForegroundColor Red
}

# ═══ 4. Diff y confirmacion ═════════════════════════════════════════════════
Paso '4/8' 'Diff local (main) vs prod'
$pn = Join-Path $tmp 'prod.norm.rules'; $ln = Join-Path $tmp 'local.norm.rules'
[System.IO.File]::WriteAllText($pn, $prodNorm, (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText($ln, $localNorm, (New-Object System.Text.UTF8Encoding($false)))
& git --no-pager diff --no-index --no-color --stat -- $pn $ln
Write-Host ''
$diff = & git --no-pager diff --no-index --no-color -U3 -- $pn $ln
foreach ($linea in $diff) {
  if ($linea.StartsWith('+') -and -not $linea.StartsWith('+++')) { Write-Host $linea -ForegroundColor Green }
  elseif ($linea.StartsWith('-') -and -not $linea.StartsWith('---')) { Write-Host $linea -ForegroundColor Red }
  else { Write-Host $linea }
}

if ($Comparar) {
  Write-Host ''
  Write-Host "HAY DIFERENCIAS: prod va ATRAS del $Archivo local (es la version del commit $($coincide.Substring(0,7))). No se desplego nada." -ForegroundColor Yellow
  Remove-Item $tmp -Recurse -Force
  exit 4
}

if ($Simulacro) {
  Write-Host ''
  Write-Host 'SIMULACRO TERMINADO (pasos 1 a 4). No se desplego nada.' -ForegroundColor Yellow
  Write-Host '(en un deploy real aqui se pide el numero del PR — vacio aborta — y la palabra DESPLEGAR)' -ForegroundColor Yellow
  Remove-Item $tmp -Recurse -Force
  exit 0
}

# La explicacion del deploy: el/los PR cuyas reglas salen. Sin PR no hay deploy
# — asi un "prod va atras" nunca se despliega sin que alguien lo reconozca por
# escrito, y la bitacora enlaza cada ruleset con su revision.
Write-Host ''
$prDeploy = (Read-Host 'PR(s) que se despliegan — numero(s), ej. 198 o "199, 201" (vacio ABORTA)').Trim()
if (-not $prDeploy) { Remove-Item $tmp -Recurse -Force; Abortar 'deploy sin PR declarado. Indica que PR(s) traen estas reglas y vuelve a correr.' }
if ($prDeploy -notmatch '^[#0-9,\s]+$') { Remove-Item $tmp -Recurse -Force; Abortar "'$prDeploy' no parece una lista de numeros de PR." }
$prDeploy = (($prDeploy -split '[,\s]+' | Where-Object { $_ } | ForEach-Object { '#' + ($_ -replace '^#', '') }) -join ' ')

Write-Host ''
Write-Host "Se va a REEMPLAZAR el ruleset vigente de $Archivo ($($prodAntes.id)) por el de main $commitCorto ($prDeploy) en el proyecto $Proyecto." -ForegroundColor Yellow
$resp = Read-Host 'Escribe DESPLEGAR para continuar (cualquier otra cosa cancela)'
if ($resp -cne 'DESPLEGAR') { Remove-Item $tmp -Recurse -Force; Abortar 'cancelado por el usuario.' }

# Reconfirma que nadie desplego durante la espera (enmienda 26-oct: la verificacion
# y el deploy van en el MISMO acto).
$archivoProd2 = Join-Path $tmp 'prod2.rules'
$prodRecheck = Bajar-Prod $archivoProd2
if ((Hash-Texto (Leer-Normalizado $archivoProd2)) -ne $hashProd) {
  Remove-Item $tmp -Recurse -Force
  Abortar "prod CAMBIO mientras esperabas la confirmacion (ahora $($prodRecheck.id)). Vuelve a correr desde el paso 1."
}

# ═══ 5. Deploy ══════════════════════════════════════════════════════════════
Paso '5/8' "firebase deploy --only $DeployOnly --project $Proyecto"
# (GOOGLE_APPLICATION_CREDENTIALS ya se rechazo en el paso 1 — el deploy sale
# de la sesion de la persona verificada alla: $quien)
& npx firebase deploy --only $DeployOnly --project $Proyecto
if ($LASTEXITCODE -ne 0) { Remove-Item $tmp -Recurse -Force; Abortar "firebase deploy fallo (codigo $LASTEXITCODE). Revisa el estado de prod con -Simulacro." }

# ═══ 6. Post-verificacion ═══════════════════════════════════════════════════
Paso '6/8' 'Post-verificacion: prod debe quedar byte-identico (normalizado) al local'
$archivoPost = Join-Path $tmp 'post.rules'
$prodDespues = Bajar-Prod $archivoPost
$hashPost = Hash-Texto (Leer-Normalizado $archivoPost)
$verificado = ($hashPost -eq $hashLocal)
if ($verificado) {
  Write-Host ("OK: ruleset {0} byte-identico al local (sha256 {1})." -f $prodDespues.id, $hashLocal.Substring(0, 16)) -ForegroundColor Green
} else {
  Write-Host '*** POST-VERIFICACION FALLIDA: prod NO es identico al archivo local. ***' -ForegroundColor Red
  Write-Host ("    prod ahora: {0}  sha256 {1}" -f $prodDespues.id, $hashPost.Substring(0, 16)) -ForegroundColor Red
  Write-Host ("    local:      sha256 {0}" -f $hashLocal.Substring(0, 16)) -ForegroundColor Red
  Write-Host '    Revisa de inmediato: puede que otra persona haya desplegado en el medio. Rollback: re-apuntar el release al ruleset anterior.' -ForegroundColor Red
}

# ═══ 7. Bitacora ════════════════════════════════════════════════════════════
Paso '7/8' "Bitacora $BitacoraRel"
$bitacora = Join-Path $RepoRoot ($BitacoraRel -replace '/', '\')
if (-not (Test-Path $bitacora)) {
  New-Item -ItemType Directory -Force -Path (Split-Path $bitacora) | Out-Null
  $enc = "# Bitacora de despliegues de $Archivo`n`nUna linea por deploy, escrita por scripts/deploy-reglas.ps1.`n`n| Fecha (UTC) | Commit | PR(s) | Ruleset nuevo | Ruleset anterior | Quien | Post-verificacion |`n|---|---|---|---|---|---|---|`n"
  [System.IO.File]::WriteAllText($bitacora, $enc, (New-Object System.Text.UTF8Encoding($false)))
}
# $quien viene del paso 1: la sesion de Firebase que EJECUTO el deploy (la
# persona), no git config de la maquina — un registro que dice "NEG
# Ingenieria" no responde quien desplego, que es su unica razon de existir.
$fechaUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$estado = if ($verificado) { 'byte-identica' } else { 'FALLIDA' }
$fila = "| $fechaUtc | $commitCorto | $prDeploy | $($prodDespues.id) | $($prodAntes.id) | $quien | $estado |"
[System.IO.File]::AppendAllText($bitacora, $fila + "`n", (New-Object System.Text.UTF8Encoding($false)))
Write-Host $fila

# El registro se commitea y empuja AQUI MISMO — no "con el proximo cambio":
# un control cuyo cumplimiento depende de la memoria de una persona no es un
# control. Si esto falla, el proximo arranque ABORTA (chequeo del paso 1)
# hasta que la linea quede commiteada y main == origin/main.
$msgCommit = "docs: bitacora deploy de $Archivo $($prodDespues.id) ($prDeploy)"
& git add -- $BitacoraRel
$okBitacora = ($LASTEXITCODE -eq 0)
if ($okBitacora) { & git commit --quiet -m $msgCommit; $okBitacora = ($LASTEXITCODE -eq 0) }
if ($okBitacora) { & git push --quiet origin main; $okBitacora = ($LASTEXITCODE -eq 0) }
if ($okBitacora) {
  Write-Host "Bitacora commiteada y empujada a origin/main: $msgCommit" -ForegroundColor Green
} else {
  Write-Host '*** LA BITACORA NO QUEDO COMMITEADA/EMPUJADA (fallo git add, commit o push). ***' -ForegroundColor Red
  Write-Host '    El deploy SI se hizo. Empuja la linea a mano:' -ForegroundColor Red
  Write-Host "      git add $BitacoraRel && git commit && git push" -ForegroundColor Red
  Write-Host '    El proximo deploy ABORTARA en el arranque hasta resolverlo.' -ForegroundColor Red
}

Paso '8/8' 'Fin'
Remove-Item $tmp -Recurse -Force
if (-not $verificado) { exit 2 }
if (-not $okBitacora) { exit 3 }
Write-Host 'Deploy de reglas completo, verificado y registrado.' -ForegroundColor Green
exit 0
