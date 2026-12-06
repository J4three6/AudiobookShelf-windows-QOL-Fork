# AudiobookShelf-windows-QOL-Fork

**Read & Listen (Libros)** es un fork de [Audiobookshelf v2.38.0](https://github.com/advplyr/audiobookshelf/releases/tag/v2.38.0) para Windows. Añade narración sincronizada con EPUB, un reproductor compacto, búsqueda y preguntas sobre EPUB con modelos locales, una biblioteca unificada y controles en la bandeja del sistema.

## Instalar la actualización en Windows

Descarga el ZIP para Windows x64 desde [Releases](https://github.com/J4three6/AudiobookShelf-windows-QOL-Fork/releases/latest), extrae todo en una carpeta y ejecuta `Instalar.bat`. Si falta Audiobookshelf, el script descarga y abre el instalador base v2.38.0. Si ya lo tienes, cierra Audiobookshelf desde el área de notificaciones antes de actualizarlo. El actualizador conserva tus datos y la aplicación de bandeja. Consulta [los cambios respecto a v2.38.0](CHANGELOG.md) y la [documentación del instalador](tools/windows-qol).

## Compilar en Windows

Compila el servidor con `npm ci` y `npm run build:server` en `audiobookshelf-read-listen`. En la subcarpeta `client`, instala las dependencias con `npm ci` y genera la interfaz web con `npm run generate`. Los scripts de bandeja necesitan los archivos del entorno de ejecución de Windows por separado. La [guía de actualización y reversión](ACTUALIZAR-CON-GIT.md) describe el repositorio original de desarrollo y su flujo de publicación.

La búsqueda por significado y las respuestas sobre EPUB requieren Ollama local. GraphRAG es opcional y tiene sus propias [instrucciones de configuración](audiobookshelf-read-listen/graphrag/README.md).

## Código y licencia

El código de la aplicación se encuentra en [audiobookshelf-read-listen](audiobookshelf-read-listen) y se distribuye bajo la [licencia GPL-3.0](audiobookshelf-read-listen/LICENSE). El código del lanzador alternativo **Libros** está en [windows-launcher](audiobookshelf-read-listen/windows-launcher).
