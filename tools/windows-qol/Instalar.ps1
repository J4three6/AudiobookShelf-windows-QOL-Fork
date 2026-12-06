$ErrorActionPreference = 'Stop'
$registryKey = 'HKCU:\Software\Audiobookshelf'
$installerUrl = 'https://github.com/mikiher/audiobookshelf-windows/releases/download/v2.38.0/AudiobookshelfInstaller.v2.38.0.exe'
$installerHash = '2031ceb7e5da1fde682af478b6dd69cafdb4c3f5d3f458e5540c53c649e76c2e'
$updater = Join-Path $PSScriptRoot 'Audiobookshelf-QOL.exe'

function Read-Installation {
    if (Test-Path -LiteralPath $registryKey) {
        Get-ItemProperty -LiteralPath $registryKey
    }
}

try {
    if (-not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
        throw 'Se requiere Windows de 64 bits para x64.'
    }
    if (-not (Test-Path -LiteralPath $updater -PathType Leaf)) {
        throw 'Extrae todo el ZIP en una carpeta antes de ejecutar Instalar.bat.'
    }

    $installation = Read-Installation
    if (-not $installation.InstallDir -and -not $installation.AppVersion) {
        $download = Join-Path ([IO.Path]::GetTempPath()) ('Audiobookshelf-' + [guid]::NewGuid() + '.exe')
        try {
            Write-Host 'Descargando el instalador original de Audiobookshelf v2.38.0...'
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -UseBasicParsing -Uri $installerUrl -OutFile $download
            if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $installerHash) {
                throw 'La descarga no coincide con el SHA-256 esperado.'
            }
            Write-Host 'Completa el asistente. Al finalizar, desmarca la opcion de abrir Audiobookshelf.'
            $setup = Start-Process -FilePath $download -ArgumentList '/SP-', '/NORESTART' -Wait -PassThru
            if ($setup.ExitCode -ne 0) {
                throw "El instalador base termino con el codigo $($setup.ExitCode)."
            }
            $installation = Read-Installation
        }
        finally {
            if (Test-Path -LiteralPath $download) {
                Remove-Item -LiteralPath $download -ErrorAction SilentlyContinue
            }
        }
    }

    if ($installation.AppVersion -notin '2.38.0', 'v2.38.0' -or -not $installation.InstallDir) {
        throw 'Se requiere Audiobookshelf para Windows v2.38.0. No se reemplazara otra version.'
    }
    $update = Start-Process -FilePath $updater -ArgumentList '--install' -Wait -PassThru
    exit $update.ExitCode
}
catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
