# Actualización para Audiobookshelf v2.38.0 en Windows x64

Extrae todos los archivos del ZIP y ejecuta `Instalar.bat` en Windows 10 u 11 x64. Si falta la versión base, el script descarga el instalador v2.38.0, comprueba su SHA-256 y abre el asistente. Completa el asistente y deja desmarcada la opción de abrir Audiobookshelf al terminar. Si ya tienes v2.38.0, cierra Audiobookshelf desde el área de notificaciones antes de actualizar. Abre Audiobookshelf al finalizar y recarga la interfaz web.

El actualizador detecta la instalación en el registro del usuario de Windows. Guarda una copia del ejecutable original y la conserva al actualizar desde QOL. Para volver al servidor original, cierra Audiobookshelf y ejecuta `Restaurar.bat`. Los archivos auxiliares de GraphRAG pueden permanecer en el disco.

El ZIP empaqueta Node.js y la voz local de respaldo eSpeak NG. Esta edición usa la bandeja original y excluye Alexa. Ollama, Python y los componentes de NVIDIA se configuran por separado para las funciones opcionales de búsqueda semántica, respuestas y GraphRAG.

## Compilación

Usa una copia temporal del código de la aplicación. Desde la raíz del repositorio, ejecuta `node tools/windows-qol/prepare-server.cjs <copia>`. La herramienta retira las rutas de Alexa, configura la ruta web original de Windows y prepara el arranque de los procesos de GraphRAG y de indexación por GPU.

1. Instala las dependencias del servidor y del cliente con `npm ci` en sus respectivas carpetas. Para el cliente, establece `CYPRESS_INSTALL_BINARY=0`.
2. Establece `ROUTER_BASE_PATH=/` y ejecuta `npm run generate` en la copia del cliente. Ejecuta `npm run build:server` en la carpeta del servidor.
3. Desde la copia del servidor, empaqueta el reemplazo con `npm exec --package=@yao-pkg/pkg@6.26.3 -- pkg --config package.json -t node24-win-x64 -o audiobookshelf.exe dist-server/index.js`.
4. Comprime los archivos `worker.py`, `export_graph.py`, `graph_config.py`, `requirements.txt`, `Install-GraphRAG.ps1` y `README.md` de la carpeta `graphrag` en un ZIP sin incluir la carpeta contenedora.
5. Compila `QolInstaller.cs` con el compilador de .NET Framework 4.x para Windows. Usa `/target:winexe /platform:x64`, agrega las referencias `System.Windows.Forms.dll` y `System.IO.Compression.dll`, e incorpora los archivos con `/resource:audiobookshelf.exe,QolServer /resource:GraphWorker.zip,QolGraphWorker`.
6. Guarda el resultado como `Audiobookshelf-QOL.exe` y comprímelo junto a `Instalar.bat`, `Instalar.ps1` y `Restaurar.bat`.

Ollama y GraphRAG son opcionales. Si usas GraphRAG, indica la carpeta real del índice EPUB con `Install-GraphRAG.ps1 -IndexDirectory`. La ruta predeterminada del script corresponde al entorno original de desarrollo.
