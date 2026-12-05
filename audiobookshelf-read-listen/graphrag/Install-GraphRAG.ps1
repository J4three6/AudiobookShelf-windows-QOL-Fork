param(
    [string]$IndexDirectory = 'E:\Libros\indexado',
    [string]$Python = 'py'
)
$ErrorActionPreference = 'Stop'
if (![IO.Path]::IsPathRooted($IndexDirectory)) { throw 'La carpeta de indices debe ser absoluta.' }
$runtime = Join-Path $IndexDirectory 'graphrag-runtime'
$env:PIP_CACHE_DIR = Join-Path $runtime 'pip-cache'
$env:TIKTOKEN_CACHE_DIR = Join-Path $runtime 'tiktoken-cache'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:LITELLM_LOCAL_MODEL_COST_MAP = 'true'
$env:LITELLM_TELEMETRY = 'False'
if (!(Test-Path -LiteralPath (Join-Path $runtime 'Scripts/python.exe'))) {
    if ($Python -eq 'py') { & $Python -3.12 -m venv $runtime }
    else { & $Python -m venv $runtime }
    if ($LASTEXITCODE -ne 0) { throw 'Se necesita Python 3.12 para preparar GraphRAG.' }
}
$runtimePython = Join-Path $runtime 'Scripts/python.exe'
& $runtimePython -m pip install -r (Join-Path $PSScriptRoot 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'No se pudo instalar GraphRAG.' }
foreach ($model in @('en_core_web_sm', 'es_core_news_sm')) {
    $packageVersion = '3.8.0'
    $package = 'https://github.com/explosion/spacy-models/releases/download/' + $model + '-' + $packageVersion + '/' + $model + '-' + $packageVersion + '-py3-none-any.whl'
    & $runtimePython -m pip install --no-deps $package
    if ($LASTEXITCODE -ne 0) { throw "No se pudo instalar $model." }
}
& $runtimePython (Join-Path $PSScriptRoot 'worker.py') --probe
if ($LASTEXITCODE -ne 0) { throw 'El entorno GraphRAG no paso la comprobacion.' }
Write-Host 'GraphRAG instalado. Reinicia Libros y elige el metodo en los ajustes.'
