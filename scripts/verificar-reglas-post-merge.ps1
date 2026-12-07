<#
.SYNOPSIS
  Verificacion POSTERIOR AL MERGE (solo lectura): avisa si produccion quedo
  ATRAS de main en firestore.rules o en storage.rules.

.DESCRIPTION
  Existe porque un merge a main NO despliega reglas: el deploy es un acto
  aparte (scripts/deploy-reglas.ps1, cuenta NOMINAL de quien despliega). Entre
  el 09-nov y el 07-dic-2026 se acumularon tres commits de firestore.rules
  mergeados y nunca desplegados (68f6f0a, #304, #312) sin que nada lo avisara.

  Que hace (nada mas):
    1. git fetch origin y exige HEAD == origin/main (se compara lo MERGEADO,
       no una rama de trabajo). Si no coincide: aborta sin consultar prod.
    2. Corre deploy-reglas.ps1 -Comparar -LlaveLectura para Firestore y para
       Storage (-Storage), cada uno en un proceso hijo de PowerShell.
    3. Resume: AL DIA / ATRAS (con los commits pendientes) / ADELANTE o
       DIVERGENTE / ERROR, y dice que hacer.

  Que NO hace: no despliega, no escribe en el repo, no imprime la llave ni el
  token (el JWT lo mintea deploy-reglas.ps1 en memoria), no sube credenciales
  a ningun servicio. Corre en la maquina de quien tiene la llave de LECTURA.

  Cuando correrlo: despues de mergear un PR que toque firestore.rules o
  storage.rules (y despues de cada deploy, como confirmacion), desde un
  checkout actualizado a main:
      git pull --ff-only
      .\scripts\verificar-reglas-post-merge.ps1 -LlaveLectura <ruta-llave-lectura>

  Codigos de salida:
    0 = los dos blancos AL DIA (prod byte-identico a main)
    4 = al menos un blanco ATRAS o ADELANTE/DIVERGENTE de main (AVISO)
    1 = no se pudo verificar (llave, red, checkout que no es origin/main)

.PARAMETER LlaveLectura
  Ruta a la llave de LECTURA (service account de solo lectura del modelo de
  tres llaves). Si se omite, se usa la variable de entorno NEG_LLAVE_LECTURA.

.PARAMETER ProdDesdeFirestore
  SOLO PRUEBAS: archivo que se usa como si fuera el firestore.rules vigente de
  prod (se pasa como -ProdDesde a deploy-reglas.ps1 -Comparar). No lee prod.

.PARAMETER ProdDesdeStorage
  SOLO PRUEBAS: igual que el anterior, para storage.rules.
#>
[CmdletBinding()]
param(
  [string]$LlaveLectura = $env:NEG_LLAVE_LECTURA,
  [string]$ProdDesdeFirestore,
  [string]$ProdDesdeStorage
)

Set-StrictMode -Version Latest
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Script   = Join-Path $PSScriptRoot 'deploy-reglas.ps1'

function Fallar([string]$msg) {
  Write-Host ''
  Write-Host "NO VERIFICADO: $msg" -ForegroundColor Red
  exit 1
}

Write-Host '=== verificar-reglas-post-merge.ps1 (solo lectura) ===' -ForegroundColor White

$usaSemillas = [bool]($ProdDesdeFirestore -or $ProdDesdeStorage)
if (-not $usaSemillas) {
  if (-not $LlaveLectura) { Fallar 'falta la llave de LECTURA: pasa -LlaveLectura <ruta> o define $env:NEG_LLAVE_LECTURA.' }
  if (-not (Test-Path $LlaveLectura)) { Fallar 'la ruta de la llave de LECTURA no existe.' }
}

# 1. Se compara lo MERGEADO: HEAD tiene que ser origin/main.
Push-Location $RepoRoot
try {
  & git fetch origin --quiet
  if ($LASTEXITCODE -ne 0) { Fallar 'git fetch origin fallo.' }
  $head   = (& git rev-parse HEAD).Trim()
  $remoto = (& git rev-parse origin/main).Trim()
} finally { Pop-Location }
if ($head -ne $remoto) {
  Fallar ("este checkout esta en $($head.Substring(0,7)) y origin/main en $($remoto.Substring(0,7)).`n" +
    "La verificacion compara lo que YA esta en main: corre 'git pull --ff-only' en un checkout de main y vuelve a correr.")
}
Write-Host "HEAD == origin/main ($($head.Substring(0,7))). Comparando con produccion..."

# 2. Un -Comparar por blanco, en proceso hijo (asi los avisos de git por
#    stderr no se vuelven errores terminantes en Windows PowerShell 5.1).
function Comparar-Blanco([string]$nombre, [bool]$esStorage, [string]$semilla) {
  $argumentos = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $Script, '-Comparar')
  if ($esStorage) { $argumentos += '-Storage' }
  if ($semilla) { $argumentos += @('-ProdDesde', $semilla) }
  elseif ($LlaveLectura) { $argumentos += @('-LlaveLectura', $LlaveLectura) }

  Write-Host ''
  Write-Host "----- $nombre -----" -ForegroundColor Cyan
  $salida = @(& powershell.exe @argumentos 2>&1 | ForEach-Object { "$_" } |
    Where-Object { $_ -notmatch '^warning: in the working copy of' })
  $codigo = $LASTEXITCODE
  $salida | ForEach-Object { Write-Host $_ }
  $texto = $salida -join "`n"

  $estado = 'ERROR'
  if ($codigo -eq 0 -and $texto -match 'SIN CAMBIOS') { $estado = 'AL DIA' }
  elseif ($codigo -eq 4 -and $texto -match 'prod va ATRAS') { $estado = 'ATRAS' }
  elseif ($codigo -eq 4) { $estado = 'ADELANTE/DIVERGENTE' }

  $pendientes = @($salida | Where-Object { $_ -match '^\s+[0-9a-f]{7,} \d{4}-\d{2}-\d{2}T' } | ForEach-Object { $_.Trim() })
  return [pscustomobject]@{ Blanco = $nombre; Estado = $estado; Codigo = $codigo; Pendientes = $pendientes; Storage = $esStorage }
}

$resultados = @(
  (Comparar-Blanco 'firestore.rules' $false $ProdDesdeFirestore),
  (Comparar-Blanco 'storage.rules'   $true  $ProdDesdeStorage)
)

# 3. Resumen.
Write-Host ''
Write-Host '=== RESUMEN ===' -ForegroundColor White
foreach ($r in $resultados) {
  switch ($r.Estado) {
    'AL DIA' { Write-Host ("{0,-16} AL DIA: produccion es byte-identica a main." -f $r.Blanco) -ForegroundColor Green }
    'ATRAS' {
      Write-Host ("{0,-16} AVISO: produccion esta ATRAS de main. {1} commit(s) de reglas mergeados y SIN desplegar:" -f $r.Blanco, $r.Pendientes.Count) -ForegroundColor Yellow
      $r.Pendientes | ForEach-Object { Write-Host "                   $_" -ForegroundColor Yellow }
      $flag = if ($r.Storage) { ' -Storage' } else { '' }
      Write-Host ("                 Lo mergeado NO esta vivo. Desplegar es un acto aparte, con la cuenta NOMINAL: .\scripts\deploy-reglas.ps1{0} desde main." -f $flag) -ForegroundColor Yellow
    }
    'ADELANTE/DIVERGENTE' {
      Write-Host ("{0,-16} AVISO GRAVE: produccion contiene algo que main nunca tuvo (deploy fuera del camino). NO desplegar hasta reunificar en main." -f $r.Blanco) -ForegroundColor Red
    }
    default { Write-Host ("{0,-16} NO VERIFICADO (codigo {1}): revisa la salida de arriba." -f $r.Blanco, $r.Codigo) -ForegroundColor Red }
  }
}

if (@($resultados | Where-Object { $_.Estado -eq 'ERROR' }).Count -gt 0) { exit 1 }
if (@($resultados | Where-Object { $_.Estado -ne 'AL DIA' }).Count -gt 0) { exit 4 }
exit 0
