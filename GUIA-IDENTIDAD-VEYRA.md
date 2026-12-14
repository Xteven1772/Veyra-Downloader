# Identidad de marca — Veyra Studio

**Nombre:** Veyra Studio  
**Eslogan:** Your media, your universe.  
**Personalidad:** creativa, anime y tecnológica.  
**Propósito:** un espacio multimedia personal para descubrir, descargar, transformar y organizar contenido desde un entorno local y privado.

## Idea central

Veyra no debe parecer un panel genérico de administración ni un clon de un descargador. Debe sentirse como un pequeño universo creativo: una herramienta técnica, cercana y expresiva, con una identidad anime marcada pero sin sacrificar legibilidad ni velocidad.

## Sistema de color

| Token | Color | Uso |
|---|---|---|
| Void | `#080711` | Fondo principal |
| Night | `#111022` | Superficies y paneles |
| Violet | `#9D76FF` | Acción primaria y selección |
| Lavender | `#C3A3FF` | Brillos, foco y acentos |
| Ice | `#79D9E8` | Estados técnicos y detalles secundarios |
| Text | `#F7F2FF` | Texto principal |
| Muted | `#9690B4` | Texto auxiliar |
| Success | `#77E6D2` | Operación correcta |
| Warning | `#FFD58A` | Atención |
| Error | `#FF829F` | Fallos y acciones destructivas |

El violeta debe dominar; el cian se usa como acento y no como segundo color dominante. Los degradados son sutiles y nunca deben reducir el contraste.

## Logotipo

El símbolo abstracto se basa en una V geométrica y una órbita: representa el espacio propio de Veyra y el movimiento de los medios entre captura, creación y biblioteca. Debe conservarse legible en tamaños pequeños. No deformar, inclinar ni recolorear arbitrariamente.

## Tipografía y composición

- Interfaz: tipografía de sistema (Segoe UI en Windows) para mantener velocidad y claridad.
- Titulares: peso alto, espaciado compacto y frases cortas.
- Datos técnicos: números tabulares y etiquetas concisas.
- Paneles: radios medios, bordes finos y profundidad moderada.
- Animación: breve y funcional; respetar `prefers-reduced-motion`.

## Presencia anime

La ilustración de Veyra funciona como acompañamiento de marca, no como obstáculo para las tareas. Se utiliza en la bienvenida, pantallas vacías seleccionadas y futuras pantallas de carga. No debe repetirse en cada tarjeta. Mantener la estética futurista violeta/cian y evitar cambios aleatorios de personaje entre pantallas.

## Voz de Veyra

- Cercana, clara, inteligente y ligeramente expresiva.
- Habla en primera persona solo cuando ayuda a que el bot sea natural.
- No exagera emojis ni usa frases largas durante tareas técnicas.
- Prioriza: qué está haciendo, qué ocurrió y qué puede hacer el usuario.
- Nunca presenta una descarga fallida como exitosa solo porque exista un archivo parcial.

## Telegram

- Una tarjeta/mensaje principal de estado por operación, editada al avanzar cuando sea posible.
- Un único GIF de estado activo por chat; reemplazar el anterior en cada transición.
- Botones breves, descriptivos y agrupados por decisión: formato, calidad, entrega y cancelación.
- Mensajes de error con causa probable y una acción concreta, sin volcar trazas técnicas ni argumentos de consola.
- Confirmaciones finales concisas; detalles adicionales solo si hay algo que el usuario deba decidir.

## Principios de producto

1. Local y privado por defecto: el backend solo escucha en `127.0.0.1`.
2. Una acción debe tener un resultado y un estado visibles.
3. Los originales no se sobrescriben sin decisión explícita.
4. Las operaciones largas deben informar fase, porcentaje, velocidad y ETA cuando existan.
5. La estética nunca debe ocultar accesibilidad, contraste o controles.
6. Web y Telegram comparten la misma voz y las mismas convenciones.
