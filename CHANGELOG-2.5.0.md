# Veyra Studio 3.0.0 — Media Library & Workflow

## Nuevo
- Catálogo local con etiquetas, colecciones y notas persistentes por archivo.
- Filtro de biblioteca por colección y búsqueda por ruta, etiquetas y notas.
- Editor de organización para aplicar tags/colección a hasta 100 archivos.
- Workflow Builder para encadenar entre 2 y 4 operaciones Studio por archivo.
- Validación de compatibilidad entre pasos antes de encolar.
- Los workflows se ejecutan como un solo trabajo por archivo dentro de la cola compartida, con progreso, cancelación e historial.
- Plantillas incluidas y guardado de plantillas personalizadas en el navegador local.

## Seguridad y preservación
- Las anotaciones se guardan en `data/library-index.json`, fuera de `downloads`.
- Las rutas se validan contra la biblioteca local antes de modificar anotaciones o encolar workflows.
- Las APIs de organización y workflow verifican el tipo de cada campo recibido antes de procesarlo.
- Cada paso genera un archivo nuevo en `downloads/Studio`; el original no se sobrescribe.
- Si un paso posterior falla, los resultados de pasos anteriores permanecen disponibles.
