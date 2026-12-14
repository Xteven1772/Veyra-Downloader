# Veyra Studio 3.0.2

## Corrección de extracción de audio

- Corregido un fallo global al descargar perfiles de audio (MP3, FLAC, M4A y OPUS) cuando estaba activa la incrustación de carátula.
- Se eliminó el argumento FFmpeg `--ppa ThumbnailsConvertor:-vf crop=...` que provocaba `Error opening output files: Filter not found` en algunos entornos de Windows.
- Se conserva la conversión de miniaturas a JPG y su incrustación como portada, junto con los metadatos. La portada conserva su relación de aspecto original; ya no se fuerza el recorte 1:1 durante la descarga.
- Se actualizó la etiqueta de la opción en la interfaz para reflejar el comportamiento real.

## Validación

- Revisados los argumentos generados para perfiles de audio.
- Pruebas estáticas de JavaScript y estructura del proyecto.
- La ejecución real con yt-dlp y FFmpeg debe confirmarse en el equipo donde están instalados esos binarios.
