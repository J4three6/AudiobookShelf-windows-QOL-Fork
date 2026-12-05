param([switch]$Tray, [switch]$Open)

$ErrorActionPreference = 'Stop'
$forkRoot = Split-Path -Parent $PSScriptRoot
if ($Tray -and $env:ABS_LIBROS_HOST -ne '1') {
    $launcher = Join-Path $forkRoot 'Libros.exe'
    if (Test-Path -LiteralPath $launcher) {
        if ($Open) { Start-Process -FilePath $launcher -ArgumentList '--open' -WindowStyle Hidden }
        else { Start-Process -FilePath $launcher -WindowStyle Hidden }
        return
    }
}
$data = Join-Path $forkRoot 'Data'
$runtime = Join-Path $PSScriptRoot 'windows-runtime'
$updates = Join-Path $forkRoot 'ReadListen-Updates'
$settingsPath = Join-Path $PSScriptRoot 'WindowsSettings.json'
$baseVersion = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json).version
$settings = @{ port = 14000; activeVersion = $baseVersion; automatic = $true }
if (Test-Path -LiteralPath $settingsPath) {
    $saved = Get-Content -Raw -LiteralPath $settingsPath | ConvertFrom-Json
    if ($saved.port -ge 1 -and $saved.port -le 65535) { $settings.port = [int]$saved.port }
    if ($saved.activeVersion -match '^[0-9]+\.[0-9]+\.[0-9]+$') { $settings.activeVersion = $saved.activeVersion }
    if ($saved.automatic -is [bool]) { $settings.automatic = $saved.automatic }
    if ($saved.epubSearchIndexDir -is [string] -and [IO.Path]::IsPathRooted($saved.epubSearchIndexDir)) { $settings.epubSearchIndexDir = $saved.epubSearchIndexDir }
}
if ($settings.epubSearchIndexDir) { $env:ABS_EPUB_SEARCH_INDEX_DIR = $settings.epubSearchIndexDir }
$env:NODE_ENV = 'production'
$env:FFMPEG_PATH = Join-Path $runtime 'ffmpeg.exe'
$env:FFPROBE_PATH = Join-Path $runtime 'ffprobe.exe'
$env:NUSQLITE3_PATH = Join-Path $runtime 'libnusqlite3.dll'
$env:ROUTER_BASE_PATH = '/audiobookshelf'
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (-not (Test-Path -LiteralPath $node)) {
    $node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
}
$server = $null
$worker = $null
$pendingVersion = $null

function Save-Settings {
    $temp = "$settingsPath.tmp"
    $settings | ConvertTo-Json | Set-Content -LiteralPath $temp -Encoding UTF8
    if (Test-Path -LiteralPath $settingsPath) { [IO.File]::Replace($temp, $settingsPath, "$settingsPath.previous") }
    else { Move-Item -LiteralPath $temp -Destination $settingsPath }
}

function Get-AppUrl { "http://127.0.0.1:$($settings.port)" }

function Get-ServerRoot {
    if ($settings.activeVersion -eq $baseVersion) { return $PSScriptRoot }
    $root = Join-Path $updates $settings.activeVersion
    if (!(Test-Path -LiteralPath (Join-Path $root 'ready.json'))) { throw 'No se encuentra la version configurada.' }
    return $root
}

function Get-ServerArguments {
    @('dist-server/index.js', '--host', '0.0.0.0', '--port', $settings.port,
      '--config', (Join-Path $data 'config'), '--metadata', (Join-Path $data 'metadata'), '--source', 'windows')
}

function Test-ServerRunning { return $null -ne $script:server -and -not $script:server.HasExited }

function Test-PortAvailable([int]$port) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Any, $port)
    $listener.ExclusiveAddressUse = $true
    try { $listener.Start(); return $true }
    catch [Net.Sockets.SocketException] { return $false }
    finally { $listener.Stop() }
}

function Install-StagedClient {
    $client = Join-Path $PSScriptRoot 'client'
    $ready = Join-Path $client 'dist-prefixed'
    if (!(Test-Path -LiteralPath (Join-Path $ready 'index.html'))) { return }
    $live = Join-Path $client 'dist'
    $backup = Join-Path $client ('dist-root-' + [guid]::NewGuid().ToString('N'))
    if (Test-Path -LiteralPath $live) { [IO.Directory]::Move($live, $backup) }
    try {
        [IO.Directory]::Move($ready, $live)
    } catch {
        if (Test-Path -LiteralPath $backup) { [IO.Directory]::Move($backup, $live) }
        throw
    }
}


function Start-Server {
    if (Test-ServerRunning) { return }
    if (!(Test-PortAvailable $settings.port)) {
        throw "El puerto $($settings.port) esta ocupado por otro proceso. Deten ese proceso o elige otro puerto."
    }
    Install-StagedClient
    if ($script:server) { $script:server.Dispose() }
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $node
    $info.Arguments = ((Get-ServerArguments) | ForEach-Object { '"' + $_ + '"' }) -join ' '
    $info.WorkingDirectory = Get-ServerRoot
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.EnvironmentVariables['ABS_TRAY_SHUTDOWN_STDIN'] = '1'
    $script:server = [Diagnostics.Process]::Start($info)
}

function Stop-Server {
    if (!$script:server) { return }
    try {
        if (Test-ServerRunning) {
            $script:server.StandardInput.Close()
            if (!$script:server.WaitForExit(8000)) {
                $script:server.Kill()
                $null = $script:server.WaitForExit(3000)
            }
        }
    } finally {
        $script:server.Dispose()
        $script:server = $null
    }
}

if (!$Tray) {
    Install-StagedClient
    Set-Location -LiteralPath (Get-ServerRoot)
    $arguments = Get-ServerArguments
    & $node @arguments
    exit $LASTEXITCODE
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName Microsoft.VisualBasic
$powerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$mutex = [Threading.Mutex]::new($false, 'Local\LibrosYAudioTray14000')
$ownsMutex = $false
$script:manualCheck = $false
$script:nextCheck = (Get-Date).AddSeconds(10)

function Show-Info([string]$message) {
    $null = [Windows.Forms.MessageBox]::Show($message, 'Libros')
}

function Invoke-TrayAction([scriptblock]$action) {
    try { & $action }
    catch { Show-Info $_.Exception.Message }
}

function Get-AlexaConfiguration {
    $file = Join-Path (Join-Path $data 'config') 'alexa-libros.json'
    if (!(Test-Path -LiteralPath $file)) { return $null }
    return Get-Content -Raw -LiteralPath $file | ConvertFrom-Json
}

function Set-AlexaPairing {
    $folder = Join-Path $data 'config'
    $configFile = Join-Path $folder 'alexa-libros.json'
    $config = Get-AlexaConfiguration
    if (!$config -or !$config.enabled -or $config.alexaUserHash) { return }
    $pendingFile = Join-Path $folder 'alexa-libros-pending.json'
    if (!(Test-Path -LiteralPath $pendingFile)) { throw 'Primero di: Alexa, abre Mi Biblioteca.' }
    $pending = Get-Content -Raw -LiteralPath $pendingFile | ConvertFrom-Json
    if ($pending.expires -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) { throw 'El codigo ha caducado. Pide otro en el Echo.' }
    $code = [Microsoft.VisualBasic.Interaction]::InputBox('Escribe los seis digitos que te dijo Alexa.', 'Vincular Mi Biblioteca', '')
    if (!$code) { return }
    if ($code -cne $pending.code -or $pending.expires -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) { throw 'El codigo no coincide o ha caducado.' }
    $config.alexaUserHash = $pending.userHash
    $temporary = $configFile + '.tmp'
    [IO.File]::WriteAllText($temporary, ($config | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
    [IO.File]::Replace($temporary, $configFile, "$configFile.previous")
    Show-Info 'Alexa vinculada. Pidele a Mi Biblioteca que reproduzca Entrevista con el vampiro.'
}

function Update-TrayIcon {
    $iconPath = Join-Path $data 'config/app-icon.png'
    if (!(Test-Path -LiteralPath $iconPath)) {
        $iconPath = Join-Path (Get-ServerRoot) 'client/dist/app-icon.png'
    }
    if (!(Test-Path -LiteralPath $iconPath)) { return }
    try {
        $file = Get-Item -LiteralPath $iconPath
        $version = "$($file.FullName):$($file.LastWriteTimeUtc.Ticks):$($file.Length)"
        if ($version -eq $script:trayIconVersion) { return }

        $stream = [IO.MemoryStream]::new([IO.File]::ReadAllBytes($file.FullName))
        $image = $null
        $bitmap = $null
        try {
            $image = [Drawing.Image]::FromStream($stream)
            $bitmap = [Drawing.Bitmap]::new($image, 32, 32)
            $handle = $bitmap.GetHicon()
            try {
                $nextIcon = [Drawing.Icon]::FromHandle($handle).Clone()
            } finally {
                $null = [LibrosTrayIconNative]::DestroyIcon($handle)
            }
        } finally {
            if ($bitmap) { $bitmap.Dispose() }
            if ($image) { $image.Dispose() }
            $stream.Dispose()
        }
        $trayIcon.Icon = $nextIcon
        if ($script:customTrayIcon) { $script:customTrayIcon.Dispose() }
        $script:customTrayIcon = $nextIcon
        $script:trayIconVersion = $version
    } catch {
        # A replacement can be in progress. Keep the current icon until the next tick.
    }
}

function Update-TrayState {
    $running = Test-ServerRunning
    $startItem.Enabled = !$running
    $stopItem.Enabled = $running
    $restartItem.Enabled = $running
    $openItem.Enabled = $running
    $alexa = Get-AlexaConfiguration
    $alexaActive = $running -and $alexa -and $alexa.enabled
    $alexaStatusItem.Text = if ($alexaActive) { 'Endpoint Alexa: Activo' } else { 'Endpoint Alexa: Desactivado' }
    $alexaPairItem.Enabled = $alexaActive -and !$alexa.alexaUserHash
    $checkItem.Enabled = !$script:worker
    $applyItem.Enabled = [bool]$script:pendingVersion
    $automaticItem.Checked = $settings.automatic
    $trayIcon.Text = "Libros | Puerto $($settings.port)"
}

function Open-App {
    if (Test-ServerRunning) { Start-Process (Get-AppUrl) }
}

function Change-Port {
    $value = [Microsoft.VisualBasic.Interaction]::InputBox('Puerto local (1 a 65535)', 'Libros', [string]$settings.port)
    if (!$value) { return }
    $port = 0
    if (![int]::TryParse($value, [ref]$port) -or $port -lt 1 -or $port -gt 65535) { throw 'El puerto debe ser un numero entre 1 y 65535.' }
    Set-ServerPort $port
}

function Set-ServerPort([int]$port) {
    if ($port -eq $settings.port) { return }
    if (!(Test-PortAvailable $port)) { throw "El puerto $port ya esta ocupado." }
    $oldPort = $settings.port
    $running = Test-ServerRunning
    if ($running) { Stop-Server }
    try {
        $settings.port = $port
        Save-Settings
        if ($running) { Start-Server }
    } catch {
        $settings.port = $oldPort
        Save-Settings
        if ($running) { Start-Server }
        throw
    }
}

function Search-Updates([bool]$manual) {
    if ($script:worker) { return }
    $null = New-Item -ItemType Directory -Path $updates -Force
    $script:manualCheck = $manual
    $script:nextCheck = (Get-Date).AddHours(6)
    $script:updateResult = Join-Path $updates ('result-' + [guid]::NewGuid().ToString('N') + '.json')
    $updateScript = Join-Path $PSScriptRoot 'Update-ReadListen.ps1'
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$updateScript`" -InstalledVersion $($settings.activeVersion) -ResultPath `"$script:updateResult`""
    $script:worker = Start-Process -FilePath $powerShell -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $updates 'update.log') -RedirectStandardError (Join-Path $updates 'update-errors.log')
}

function Complete-UpdateCheck {
    $script:worker.Dispose()
    $script:worker = $null
    if (!(Test-Path -LiteralPath $script:updateResult)) {
        if ($script:manualCheck) { Show-Info 'El proceso de actualizacion termino sin resultado. Consulta update-errors.log.' }
        return
    }
    $result = Get-Content -Raw -LiteralPath $script:updateResult | ConvertFrom-Json
    Remove-Item -LiteralPath $script:updateResult
    switch ($result.status) {
        'current' {
            if ($script:manualCheck) { Show-Info "Estas al dia. GitHub publica $($result.windows) con servidor $($result.version)." }
        }
        'ready' {
            $script:pendingVersion = $result.version
            if ($script:manualCheck) { Show-Info "La version $($result.version) esta lista. Para instalarla, elige Aplicar actualizacion." }
            else {
                $trayIcon.ShowBalloonTip(5000, 'Libros', "Version $($result.version) lista para aplicar.", [Windows.Forms.ToolTipIcon]::Info)
            }
        }
        'error' {
            if ($script:manualCheck) { Show-Info "$($result.message)`n`nRegistro: $(Join-Path $updates 'update.log')" }
        }
    }
}

function Apply-Update {
    if (!$script:pendingVersion) { return }
    $version = $script:pendingVersion
    if ([Windows.Forms.MessageBox]::Show("Se guardara una copia de la base de datos y se iniciara la version $version. Continuar?", 'Libros', 'YesNo') -ne 'Yes') { return }
    $previous = $settings.activeVersion
    Stop-Server
    $database = Join-Path $data 'config\absdatabase.sqlite'
    $backup = Join-Path $updates ('abs-before-' + $version + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.sqlite')
    $backupCode = "const s=require('node:sqlite');const d=new s.DatabaseSync(process.argv[1],{readOnly:true});s.backup(d,process.argv[2]).then(()=>d.close()).catch(e=>{console.error(e);process.exitCode=1})"
    & $node -e $backupCode -- $database $backup
    if ($LASTEXITCODE -ne 0) { Start-Server; throw 'No se pudo respaldar la base de datos. Se ha conservado la version anterior.' }
    $settings.activeVersion = $version
    try {
        Save-Settings
        Start-Server
    } catch {
        $settings.activeVersion = $previous
        Save-Settings
        throw
    }
    $script:pendingVersion = $null
}

try {
    try { $ownsMutex = $mutex.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $ownsMutex = $true }
    if (!$ownsMutex) {
        if ($Open) { Start-Process (Get-AppUrl) }
        return
    }

    $icon = [Drawing.Icon]::new((Join-Path $PSScriptRoot 'LibrosYAudio.ico'))
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class LibrosTrayIconNative {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool DestroyIcon(IntPtr handle);
}
"@
    $trayIcon = [Windows.Forms.NotifyIcon]::new()
    $trayIcon.Icon = $icon
    $menu = [Windows.Forms.ContextMenuStrip]::new()
    $openItem = $menu.Items.Add('Abrir Libros')
    $startItem = $menu.Items.Add('Iniciar servidor')
    $stopItem = $menu.Items.Add('Detener servidor')
    $restartItem = $menu.Items.Add('Reiniciar servidor')
    $alexaStatusItem = $menu.Items.Add('Endpoint Alexa: Desactivado')
    $alexaStatusItem.Enabled = $false
    $alexaPairItem = $menu.Items.Add('Vincular Mi Biblioteca con Alexa...')
    $alexaPairItem.add_Click({ Invoke-TrayAction { Set-AlexaPairing; Update-TrayState } })
    $portItem = $menu.Items.Add('Cambiar puerto...')
    $null = $menu.Items.Add('-')
    $checkItem = $menu.Items.Add('Buscar actualizaciones')
    $automaticItem = $menu.Items.Add('Descargar actualizaciones automaticamente')
    $applyItem = $menu.Items.Add('Aplicar actualizacion')
    $null = $menu.Items.Add('-')
    $exitItem = $menu.Items.Add('Salir')

    $openItem.add_Click({ Invoke-TrayAction { Open-App } })
    $startItem.add_Click({ Invoke-TrayAction { Start-Server; Update-TrayState } })
    $stopItem.add_Click({ Invoke-TrayAction { Stop-Server; Update-TrayState } })
    $restartItem.add_Click({
        Invoke-TrayAction {
            try {
                if (Test-ServerRunning) {
                    Stop-Server
                    Start-Server
                }
            } finally {
                Update-TrayState
            }
        }
    })
    $portItem.add_Click({ Invoke-TrayAction { Change-Port; Update-TrayState } })
    $checkItem.add_Click({ Invoke-TrayAction { Search-Updates $true; Update-TrayState } })
    $automaticItem.add_Click({ Invoke-TrayAction { $settings.automatic = !$settings.automatic; Save-Settings; Update-TrayState } })
    $applyItem.add_Click({ Invoke-TrayAction { Apply-Update; Update-TrayState } })
    $exitItem.add_Click({ [Windows.Forms.Application]::ExitThread() })
    $menu.add_Opening({ Update-TrayState })
    $trayIcon.ContextMenuStrip = $menu
    $trayIcon.add_MouseDoubleClick({
        param($sender, $eventArgs)
        if ($eventArgs.Button -eq [Windows.Forms.MouseButtons]::Left) { Invoke-TrayAction { Open-App } }
    })
    $timer = [Windows.Forms.Timer]::new()
    $timer.Interval = 1000
    $timer.add_Tick({
        Update-TrayIcon
        if ($script:openWhenReady -and (Test-ServerRunning)) {
            try {
                $health = Invoke-WebRequest -UseBasicParsing -Uri ((Get-AppUrl) + '/healthcheck') -TimeoutSec 1
                if ($health.StatusCode -eq 200) {
                    $script:openWhenReady = $false
                    Invoke-TrayAction { Open-App }
                }
            } catch {}
        }
        if ($script:worker -and $script:worker.HasExited) {
            Invoke-TrayAction { Complete-UpdateCheck; Update-TrayState }
        } elseif (!$script:worker -and $settings.automatic -and (Get-Date) -ge $script:nextCheck) {
            Invoke-TrayAction { Search-Updates $false; Update-TrayState }
        }
    })
    Update-TrayIcon
    $trayIcon.Visible = $true
    Invoke-TrayAction { Start-Server }
    Update-TrayState
    $script:openWhenReady = $Open.IsPresent
    $timer.Start()
    [Windows.Forms.Application]::Run()
} finally {
    if ($timer) { $timer.Stop(); $timer.Dispose() }
    if ($trayIcon) { $trayIcon.Visible = $false; $trayIcon.Dispose() }
    if ($menu) { $menu.Dispose() }
    if ($script:customTrayIcon) { $script:customTrayIcon.Dispose() }
    if ($icon) { $icon.Dispose() }
    if ($ownsMutex) {
        Stop-Server
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
}
