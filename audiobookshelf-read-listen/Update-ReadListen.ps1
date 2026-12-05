param(
    [Parameter(Mandatory=$true)][version]$InstalledVersion,
    [Parameter(Mandatory=$true)][string]$ResultPath
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$updates = Join-Path (Split-Path -Parent $PSScriptRoot) 'ReadListen-Updates'
$releaseApi = 'https://api.github.com/repos/mikiher/audiobookshelf-windows/releases/latest'
$base = '1430c9fc642d586ff91c8d4cbed20aab2c47e473'
$nodeBin = Join-Path $env:ProgramFiles 'nodejs'
$env:Path = "$nodeBin;$env:Path"
$env:ROUTER_BASE_PATH = '/audiobookshelf'
$env:CYPRESS_INSTALL_BINARY = '0'

function Invoke-Checked {
    param([string]$Executable, [string[]]$CommandArguments)
    $ErrorActionPreference = 'Continue'
    & $Executable @CommandArguments 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$Executable fallo (codigo $LASTEXITCODE). Consulte el registro de la actualizacion." }
}

try {
    $publication = Invoke-RestMethod -UseBasicParsing -Uri $releaseApi -TimeoutSec 20 -Headers @{ 'User-Agent' = 'Libros-y-Audio'; 'Accept' = 'application/vnd.github+json' }
    if ($publication.tag_name -notmatch '^v[0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?$') { throw 'La publicacion de Windows no tiene una version estable reconocida.' }
    if ($publication.body -match 'https://github\.com/advplyr/audiobookshelf/releases/tag/(v[0-9]+\.[0-9]+\.[0-9]+)\b') {
        $tag = $Matches[1]
    } else {
        $tag = 'v' + (($publication.tag_name.Substring(1) -split '\.' | Select-Object -First 3) -join '.')
    }
    $version = [version]$tag.Substring(1)
    $result = @{ status = 'current'; version = $version.ToString(); windows = $publication.tag_name }
    if ($version -gt $InstalledVersion) {
        $null = New-Item -ItemType Directory -Path $updates -Force
        $release = Join-Path $updates $version.ToString()
        if (!(Test-Path -LiteralPath (Join-Path $release 'ready.json'))) {
            $staging = Join-Path $updates ($version.ToString() + '-build-' + [guid]::NewGuid().ToString('N'))
            $patch = "$staging.patch"
            Invoke-Checked git.exe @('-C', $PSScriptRoot, 'diff', '--binary', "--output=$patch", $base, '--', 'client', 'server', 'index.js', 'package.json', 'package-lock.json')
            Invoke-Checked git.exe @('clone', '--depth', '1', '--branch', $tag, 'https://github.com/advplyr/audiobookshelf.git', $staging)
            Push-Location -LiteralPath $staging
            try {
                Invoke-Checked git.exe @('fetch', '--depth', '1', 'origin', $base)
                Invoke-Checked git.exe @('apply', '--3way', $patch)
                foreach ($file in @('server/utils/narratedEpub.js', 'server/utils/narratedProgress.js', 'server/utils/alexaCatalog.js', 'server/utils/alexaChapters.js', 'server/utils/playbackDevices.js', 'client/components/player/PlaybackDevices.vue', 'server/utils/alexaOAuthStore.js', 'server/routers/AlexaOAuthRouter.js', 'server/routers/AlexaRouter.js')) {
                    if (Test-Path -LiteralPath $file) { throw "La actualizacion ya contiene $file. Revise la integracion." }
                    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $file
                }
                Invoke-Checked npm.cmd @('ci', '--no-audit', '--no-fund')
                Invoke-Checked npm.cmd @('test')
                Push-Location client
                try {
                    Invoke-Checked npm.cmd @('ci', '--no-audit', '--no-fund')
                    Invoke-Checked npm.cmd @('run', 'generate')
                } finally { Pop-Location }
                if (!(Test-Path -LiteralPath 'client/dist/index.html') -or !(Test-Path -LiteralPath 'dist-server/index.js')) {
                    throw 'No se encontraron los archivos compilados.'
                }
            } finally { Pop-Location }
            if (Test-Path -LiteralPath $release) { throw 'Ya existe un directorio para esta version sin confirmar.' }
            @{ server = $version.ToString(); windows = $publication.tag_name } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $staging 'ready.json') -Encoding UTF8
            Move-Item -LiteralPath $staging -Destination $release
            Remove-Item -LiteralPath $patch
        }
        $result.status = 'ready'
    }
    $result | ConvertTo-Json | Set-Content -LiteralPath $ResultPath -Encoding UTF8
} catch {
    @{ status = 'error'; message = $_.Exception.Message } | ConvertTo-Json | Set-Content -LiteralPath $ResultPath -Encoding UTF8
    exit 1
}
