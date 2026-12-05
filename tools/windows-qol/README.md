# Actualización para Audiobookshelf v2.38.0 en Windows x64

Instala primero la versión oficial v2.38.0 para Windows. Haz un respaldo de los datos de Audiobookshelf desde la interfaz web, cierra el programa desde el área de notificaciones y ejecuta el actualizador. Después vuelve a abrir Audiobookshelf y recarga la interfaz.

El actualizador detecta la instalación en el registro del usuario de Windows. Guarda una copia del ejecutable original del servidor y conserva la aplicación de bandeja y los datos de la biblioteca. Para revertir la actualización, cierra Audiobookshelf y ejecuta otra vez el mismo archivo. Los archivos auxiliares de GraphRAG pueden permanecer en el disco.

Esta edición excluye Alexa y el lanzador alternativo Libros. Ollama, Python y los componentes de NVIDIA se instalan por separado.

## Compilación

Usa una copia temporal del código de la aplicación. Desde la raíz del repositorio, ejecuta `node tools/windows-qol/prepare-server.cjs <copia>`. La herramienta retira las rutas de Alexa, configura la ruta web original de Windows y prepara el arranque de los procesos de GraphRAG y de indexación por GPU.

1. Instala las dependencias del servidor y del cliente con `npm ci` en sus respectivas carpetas. Para el cliente, establece `CYPRESS_INSTALL_BINARY=0`.
2. Establece `ROUTER_BASE_PATH=/` y ejecuta `npm run generate` en la copia del cliente. Ejecuta `npm run build:server` en la carpeta del servidor.
3. Desde la copia del servidor, empaqueta el reemplazo con `npm exec --package=@yao-pkg/pkg@6.26.3 -- pkg --config package.json -t node24-win-x64 -o audiobookshelf.exe dist-server/index.js`.
4. Comprime los archivos `worker.py`, `export_graph.py`, `graph_config.py`, `requirements.txt`, `Install-GraphRAG.ps1` y `README.md` de la carpeta `graphrag` en un ZIP sin incluir la carpeta contenedora.
5. Compila `QolInstaller.cs` con el compilador de .NET Framework 4.x para Windows. Usa `/target:winexe /platform:x64`, agrega las referencias `System.Windows.Forms.dll` y `System.IO.Compression.dll`, e incorpora los archivos con `/resource:audiobookshelf.exe,QolServer /resource:GraphWorker.zip,QolGraphWorker`.

Ollama y GraphRAG son opcionales. Si usas GraphRAG, indica la carpeta real del índice EPUB con `Install-GraphRAG.ps1 -IndexDirectory`. La ruta predeterminada del script corresponde al entorno original de desarrollo.
