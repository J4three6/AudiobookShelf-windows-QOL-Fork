# Registro de cambios

## v2.38.0-qol.4

- El modo vertical utiliza el ancho disponible. El margen lateral del texto se puede ajustar hasta 500 px en ambos modos, con un límite proporcional en pantallas estrechas.
- Las zonas táctiles para pasar de página parten de los bordes de la ventana. Las flechas visibles responden en toda su área.
- El EPUB se abre con los ajustes guardados y recupera el pasaje al cambiar de modo de lectura.
- Re Pág y Av Pág cambian de capítulo. Izquierda y derecha cambian de capítulo en modo vertical y de página en modo paginado. Arriba y abajo desplazan el texto en modo vertical.

## v2.38.0-qol.3

- El desplazamiento vertical carga el capítulo actual. Los bordes y las flechas izquierda y derecha cambian de capítulo. El salto hacia atrás abre el final del capítulo anterior.
- Ajusta el desplazamiento rápido en iPhone y añade un botón para volver al inicio del capítulo.
- Guarda márgenes de texto independientes para Páginas y Desplazamiento vertical.
- Incorpora un selector de fuentes con la opción de conservar la tipografía del libro.
- Añade Bionic Reading con color configurable para español, francés, inglés, ruso e italiano.
- Permite desactivar la narración TTS y sincronizada por libro en el navegador.

## v2.38.0-qol.2 · 6 de diciembre de 2026

- El lector EPUB ofrece páginas o desplazamiento continuo por capítulo. En modo páginas admite gestos horizontales y toques en márgenes laterales de ancho configurable.
- Añade el tema negro puro y sincroniza el color del área superior de iOS con el tema del lector (el color de la barra superior aún no funciona al 100%). 
- El selector de narrador reúne los audiolibros vinculados y las voces TTS locales. Admite detección de español, francés, inglés, ruso e italiano y un reproductor compacto que salta por oraciones (las voces TTS aún no funcionan en iOS).
- La narración comienza en el texto visible o mediante doble clic. El cambio de narrador intenta mantener la posición de lectura y el lector puede cerrarse por separado del reproductor de audiolibros.
- El ZIP para Windows x64 incorpora un instalador que descarga y verifica la base v2.38.0 cuando hace falta. Incluye un script para restaurar el servidor original.

## AudiobookShelf-windows-QOL-Fork · 5 de diciembre de 2026

Cambios de Read & Listen (Libros) respecto a [Audiobookshelf v2.38.0](https://github.com/advplyr/audiobookshelf/releases/tag/v2.38.0). La referencia del instalador de Windows es [audiobookshelf-windows v2.38.0](https://github.com/mikiher/audiobookshelf-windows/releases/tag/v2.38.0).

### Reproductor y lectura sincronizada

- Vincula archivos EPUB con sus audiolibros y sigue la narración con resaltado de oraciones y palabras.
- Elige entre las narraciones disponibles. Inicia la reproducción desde la página actual o desde un resultado de búsqueda sincronizado y sigue la narración al pasar de página.
- Personaliza los colores del resaltado o toma los colores del resaltado y del reproductor de la portada.
- Transfiere la reproducción entre reproductores web conectados a la misma cuenta. El dispositivo de destino confirma la transferencia.
- Colapsa el reproductor con la flecha junto a la X. La franja compacta conserva el avance y los controles de capítulo anterior, retroceder, reproducir o pausar, avanzar y capítulo siguiente.
- Centra los controles de reproducción aunque la flecha y la X estén superpuestas a la derecha. Añade 9 px de separación debajo de la barra de avance.
- Respeta la preferencia de avance por capítulo o por libro completo en ambos modos. La interfaz web, la navegación y el lector EPUB reservan la altura que ocupa el reproductor.
- Activa por defecto la pista por capítulo y los colores automáticos, respetando las preferencias guardadas.

### Lector EPUB

- Añade una barra de progreso del capítulo de 3 px en el borde inferior del lector, justo encima del reproductor si está abierto. Se adapta a los temas claro, oscuro y sepia. Está activada por defecto y se puede apagar desde las opciones del lector.
- Establece la escala de letra y el interlineado en 150 % por defecto y respeta los ajustes ya guardados.
- Añade inversión de SVG monocromáticos, controles de tipografía y grosor de letra, navegación de página adaptable y selección de narración.
- Detecta cambios en archivos EPUB durante el escaneo para volver a procesarlos.

### Búsqueda y preguntas

- Busca en las bibliotecas accesibles. Encuentra texto literal o pasajes por significado en los EPUB, así como coincidencias en los metadatos, y abre los resultados en su ubicación.
- Haz preguntas sobre un EPUB con Ollama local. Las respuestas aparecen conforme se generan e incluyen citas que abren el pasaje correspondiente.
- Amplía el contexto alrededor de cada pasaje citado, combina fragmentos superpuestos, respeta el orden narrativo y aplica límites de contexto.
- Admite búsqueda vectorial por pasajes y los métodos Standard y Fast de GraphRAG. Sus resultados conservan la referencia al texto original.
- Permite elegir modelos locales independientes para embeddings, indexación de grafos y respuestas. Muestra los modelos instalados, el método activo, las etapas de indexación y el avance estimado de la cola.
- Ofrece indexación paralela opcional con dos GPU NVIDIA. Muestra el estado por proceso, permite cancelar, conserva la cola y da prioridad a las respuestas interactivas en el uso de la memoria de GPU.
- Incluye una utilidad que cuenta palabras y caracteres del catálogo EPUB usando la CPU y exporta informes de texto, CSV y JSON.

### Bibliotecas e integraciones

- Añade la biblioteca virtual **Todo**, de solo lectura, que reúne los libros a los que tiene acceso el usuario. Puede abrirse por defecto.
- Respeta los permisos de bibliotecas y etiquetas. Las colecciones y listas de reproducción conservan su biblioteca de origen.
- Añade vinculación de cuenta, acceso al catálogo y soporte de capítulos para Alexa, con estado y vinculación en la bandeja de Windows. La actualización pública para la instalación original excluye Alexa.

### Windows, identidad y mantenimiento

- Añade el lanzador **Libros** y los scripts para iniciar el servidor en segundo plano, detenerlo de forma ordenada y reiniciarlo con una sola opción en la bandeja.
- Permite cambiar el puerto y preparar una compilación web para el siguiente arranque. Conserva una copia de la interfaz anterior al actualizar.
- Permite personalizar el nombre y el icono del servidor. Actualiza los iconos y la caché de la aplicación web progresiva.
- Documenta el flujo de actualización y reversión por GitHub. Añade una herramienta interna para sincronizar cambios y pruebas de regresión para búsqueda, indexación, uso de GPU, permisos de biblioteca y publicación.
