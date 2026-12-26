# Arnes de prueba de la guarda del PR. Extrae la funcion REAL del script con el
# parser de PowerShell (nada de copiarla: una copia divergiria) y la ejercita
# contra PRs de verdad de este repositorio.
#
# No es parte del deploy. Se corre a mano desde la raiz del repo:
#   powershell -NoProfile -File scripts\_prueba-guarda-pr.ps1

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'deploy-funciones.ps1'

# ── 1. ¿Parsea? ─────────────────────────────────────────────────────────────
$errores = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($script, [ref]$null, [ref]$errores)
if ($errores -and $errores.Count -gt 0) {
  Write-Host "PARSEO: FALLA con $($errores.Count) error(es)" -ForegroundColor Red
  $errores | ForEach-Object { Write-Host "  linea $($_.Extent.StartLineNumber): $($_.Message)" -ForegroundColor Red }
  exit 1
}
Write-Host 'PARSEO: ok, sin errores de sintaxis' -ForegroundColor Green

# ── 2. Extraer la funcion real y cargarla ───────────────────────────────────
$fn = $ast.Find({
    param($nodo)
    $nodo -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $nodo.Name -eq 'Resolver-EstadoPr'
  }, $true)
if (-not $fn) { Write-Host 'No se encontro Resolver-EstadoPr' -ForegroundColor Red; exit 1 }
Invoke-Expression $fn.Extent.Text
Write-Host 'FUNCION: Resolver-EstadoPr cargada desde el archivo real' -ForegroundColor Green

$fallos = 0
function Comprobar([string]$caso, [string]$pr, [string]$esperado) {
  $r = Resolver-EstadoPr $pr
  $ok = ($r.estado -eq $esperado)
  if (-not $ok) { $script:fallos++ }
  $color = if ($ok) { 'Green' } else { 'Red' }
  $marca = if ($ok) { 'OK  ' } else { 'FALLA' }
  Write-Host ("  $marca $caso -> $($r.estado) (esperado $esperado)") -ForegroundColor $color
  Write-Host ("        motivo: $($r.motivo)") -ForegroundColor DarkGray
}

# ── 3. Camino gh (autoritativo) ─────────────────────────────────────────────
# Necesita gh instalado, con sesion y con red. Sin eso no se da por fallido:
# se dice que no se pudo probar — el respaldo de abajo corre igual.
Write-Host ''
Write-Host 'CAMINO 1 - gh:' -ForegroundColor Cyan
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  Write-Host '  (omitido: gh no esta instalado en este equipo)' -ForegroundColor Yellow
} else {
  Comprobar 'PR mergeado a main (#340)'        '340'    'MERGEADO'
  Comprobar 'con almohadilla (#340)'           '#340'   'MERGEADO'
  Comprobar 'PR abierto (#314)'                '314'    'NO_MERGEADO'
  Comprobar 'PR inexistente (#999999)'         '999999' 'INDETERMINADO'
}

# ── 4. Camino historial (respaldo), forzando que gh falle ───────────────────
# Un 'gh' local que devuelve codigo != 0 hace caer la funcion al respaldo, que
# es exactamente lo que pasaria en un equipo sin gh o con gh sin sesion.
function gh { $global:LASTEXITCODE = 1; 'simulando gh caido' }
Write-Host ''
Write-Host 'CAMINO 2 - historial (gh forzado a fallar):' -ForegroundColor Cyan
Comprobar 'PR mergeado con merge commit (#340)' '340'    'MERGEADO'
Comprobar 'el #34, que tambien esta mergeado'   '34'     'MERGEADO'
Comprobar 'PR abierto, sin commit de merge'     '314'    'INDETERMINADO'
Comprobar 'PR inexistente'                      '999999' 'INDETERMINADO'

# El anclaje: #34 y #340 son commits DISTINTOS. Si el patron no llevara el
# ' from ' final, buscar '#34' encontraria los dos y el resultado seria
# INDETERMINADO por ambiguedad.
$c34 = (Resolver-EstadoPr '34').commit
$c340 = (Resolver-EstadoPr '340').commit
Write-Host ''
if ($c34 -and $c340 -and $c34 -ne $c340) {
  Write-Host "  OK   anclaje: #34 -> $($c34.Substring(0,7)) y #340 -> $($c340.Substring(0,7)), sin colision" -ForegroundColor Green
} else {
  Write-Host "  FALLA anclaje: #34='$c34' #340='$c340'" -ForegroundColor Red
  $fallos++
}

Write-Host ''
if ($fallos -eq 0) {
  Write-Host 'TODO EN VERDE' -ForegroundColor Green
  exit 0
}
Write-Host "$fallos comprobacion(es) en rojo" -ForegroundColor Red
exit 1
