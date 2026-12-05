param([switch]$Check, [switch]$Validate)
$ErrorActionPreference = 'Stop'
try {
    $projectRoot = Split-Path -Parent $PSScriptRoot
    Set-Location -LiteralPath $projectRoot
    foreach ($tool in @('git', 'node', 'npm')) {
        if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Falta $tool. Instalalo antes de continuar." }
    }
    if (!$Check -and !$Validate) {
        if (!(Get-Command gh -ErrorAction SilentlyContinue)) {
            Write-Host 'Instalando GitHub CLI (solo la primera vez)...'
            & winget.exe install --id GitHub.cli --exact --source winget --accept-package-agreements --accept-source-agreements
            if ($LASTEXITCODE -ne 0) { throw 'No se pudo instalar GitHub CLI.' }
            $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
            if (!(Get-Command gh -ErrorAction SilentlyContinue)) { throw 'Cierra esta ventana y vuelve a abrir Subir-Cambios.bat para cargar GitHub CLI.' }
        }
        $ErrorActionPreference = 'Continue'
        & gh auth status --hostname github.com 2>$null
        $authorized = $LASTEXITCODE -eq 0
        $ErrorActionPreference = 'Stop'
        if (!$authorized) {
            Write-Host 'Inicia sesion en GitHub en el navegador. No compartas tu clave con el script.'
            & gh auth login --hostname github.com --web --git-protocol https
            if ($LASTEXITCODE -ne 0) { throw 'GitHub no autorizo la sesion.' }
        }
    }
    $arguments = @((Join-Path $PSScriptRoot 'push-changes.mjs'))
    if ($Check) { $arguments += '--check' }
    if ($Validate) { $arguments += '--validate' }
    & node @arguments
    exit $LASTEXITCODE
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
