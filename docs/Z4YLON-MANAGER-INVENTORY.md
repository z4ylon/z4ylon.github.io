# Inventario técnico de Z4YLON para Z4YLON Manager

**Base revisada:** `main` en el commit `eeb89a2fa9f790e43aa9856b4b9d934d20e00735`.
**Alcance:** lectura del árbol y de los principales archivos de datos, páginas, componentes, multimedia y workflows. No se ha modificado el código de producción.

## 1. Resumen ejecutivo

La web ya tiene una base útil para el gestor: Astro genera páginas estáticas, hay un archivo central de datos editoriales (`src/data/site.ts`), un histórico local de Bandsintown (`src/data/events.json`) y una capa de medios que aprovecha `astro:assets`.

El problema no es que todo esté disperso, sino que la centralización es parcial:

- Parte del contenido editorial está en `site.ts`.
- Otra parte está escrita directamente en páginas Astro.
- Las selecciones de imágenes y vídeos, los textos alternativos y los pies de foto se definen en varias páginas.
- Los archivos multimedia se encuentran en distintos directorios y se referencian desde código.
- Los datos de actuaciones y la lógica de sincronización deben coordinarse con PR #5 antes de diseñar la gestión editorial de eventos.

**Conclusión:** no hay que rehacer la web. Hay que extraer gradualmente los datos editoriales que hoy están en páginas/componentes y convertirlos en fuentes de datos estructuradas, conservando las plantillas y la capa visual.

## 2. Inventario por áreas

### Datos editoriales

`src/data/site.ts` tiene unas 329 líneas y agrupa, entre otros:

- Identidad, metadatos, contacto y enlaces sociales.
- Navegación y géneros musicales.
- Estadísticas y biografía.
- Estilo musical, hitos y residencias.
- Marcas, servicios y tipos de recinto.
- Proceso de contratación.
- Equipo, rider y guía de marca.
- Clientes de diseño y preguntas frecuentes.
- Sesiones, playlists y pies de foto.

Es una buena fuente inicial para migrar, pero mezcla información de naturaleza distinta. No conviene trasladar todo de una vez ni convertir datos técnicos/identidad en campos de edición libre.

### Páginas con contenido editorial dentro del código

- `src/pages/index.astro`: textos de secciones, subtítulos, selección de vídeos de directo, collage y bloques de portada.
- `src/pages/diseno.astro`: textos de secciones, textos alternativos, selección y orden de logos, vídeos y flyers.
- `src/pages/press-kit.astro`: títulos del dossier, selección de fotos de prensa, flyers, recursos de marca y presentación de hitos.
- `src/pages/musica.astro`: selección de portadas y presentación de sesiones/playlists.
- `src/pages/contacto.astro`: canales de contacto y selección de FAQs.
- `src/pages/shows.astro`: mapa/territorios y presentación de datos derivados de eventos.
- Componentes como `Header.astro` y `Footer.astro` consumen datos de `site.ts`, pero también contienen estructura y textos de interfaz que deben permanecer como parte de la plantilla cuando sean etiquetas funcionales.

No todo texto visible tiene que convertirse en un campo del CMS. Los mensajes de interfaz, accesibilidad y estructura estable pueden seguir en código; los textos editoriales que el usuario quiera cambiar deben pasar a datos.

### Eventos y Bandsintown

En `main`:

- `src/data/events.json` es el respaldo local de actuaciones.
- `src/lib/events.ts` normaliza eventos y contiene lógica para calcular agenda, ciudades y estadísticas.
- La página de inicio y la página Shows consumen `getEvents()`.
- La auditoría/sincronización en evolución está en PR #5, todavía abierta y en borrador.

PR #5 propone una sincronización acumulativa por ID que conserva los eventos ausentes, valida anomalías, exporta informes y actualiza el histórico solo si las comprobaciones pasan. Su rama incluye cambios en `events.json`, `src/lib/events.ts`, workflows y un nuevo sincronizador.

**Dependencia importante:** no desarrollar un segundo editor de los campos de Bandsintown. Antes de conectar Manager a los eventos, hay que cerrar y probar la fuente sincronizada de PR #5. El CMS solo debe guardar contenido editorial separado, relacionado por el ID estable de Bandsintown.

Modelo conceptual:
- Datos de actuación: propiedad de Bandsintown y de su sincronizador.
- Contenido editorial: propiedad de Z4YLON, con ID de evento, texto, categoría, etiquetas, selección de medios y destacado.
- Incidencias de auditoría: decisiones explícitas del usuario; ausencia en API nunca equivale a borrado.

### Multimedia y rendimiento

Inventario del árbol de `main`:

- 140 archivos dentro de `src/assets`, `public/media` y `public/press`.
- 28 vídeos MP4 en `public/media`.
- Tamaño conjunto de esos vídeos: aproximadamente 138 MB.
- El vídeo más pesado inventariado es `public/media/visuals/visual-11.mp4`, de aproximadamente 32,9 MB.
- El dossier PDF público pesa aproximadamente 15,2 MB.

La cifra incluye los archivos del árbol, no una medición de descarga de la web ni de transferencia real al visitante.

La capa `src/lib/media.ts` ya:
- descubre imágenes dentro de `src/assets`;
- genera miniaturas y versiones grandes con `astro:assets`;
- solicita formatos WebP/AVIF y tamaños concretos;
- crea elementos de galería para imágenes y vídeos.

Los vídeos se sirven desde `public/media` y se acompañan de pósteres en `src/assets/posters`. Esta separación debe conservarse o mejorarse, no eliminarse sin pruebas.

**Decisión recomendada:** la biblioteca del CMS debe registrar los medios y sus metadatos, pero no debe convertir automáticamente todos los originales en recursos públicos sin optimización. Las imágenes nuevas deben pasar por el pipeline de Astro; los vídeos deben tener miniatura/póster, carga diferida y límites de tamaño. No borrar ni mover los medios existentes durante la primera fase.

### Publicación y workflows

`.github/workflows/deploy.yml`:
- construye con Node 24;
- instala con `npm ci`;
- ejecuta `npm run build`;
- despliega GitHub Pages después de una compilación correcta;
- también ejecuta compilaciones programadas para mantener actualizada la agenda.

`.github/workflows/bandsintown-audit.yml` en `main` es una auditoría de solo lectura que guarda un informe y exportaciones como artifact. PR #5 propone sustituir/ampliar este flujo por sincronización validada y persistente.

`package.json` utiliza Astro, React, TypeScript, integración Astro React, sitemap y herramientas de comprobación. No hay un framework de CMS, servidor privado ni dependencia de base de datos en el proyecto actual.

## 3. Qué debe poder editarse desde Manager

Primera matriz de gestión recomendada:

| Área | Campos gestionables | Fuente |
|---|---|---|
| Actuaciones | Texto editorial, categoría, etiquetas, medios, destacado | Z4YLON Manager |
| Datos de actuación | Fecha, título, venue, ciudad, URL, estado sincronizado | Bandsintown / PR #5 |
| Biblioteca | Archivo, título, alt, pie, crédito, fecha, etiquetas | Z4YLON Manager |
| Galerías | Selección, orden, título y relación con página/evento | Z4YLON Manager |
| Inicio | Titulares editoriales, textos, selecciones de medios y destacados | Z4YLON Manager |
| Press kit | Biografía editorial, hitos, residencias, fotos y documentos seleccionados | Z4YLON Manager |
| Diseño | Textos, proyectos, logos, vídeos y flyers seleccionados | Z4YLON Manager |
| Música | Sesiones, playlists, portadas y descripciones | Z4YLON Manager |
| Contacto | Canales visibles, textos y FAQs relacionadas | Z4YLON Manager |
| Navegación | Etiquetas y orden solo si se decide que sean editables | Z4YLON Manager |

Los valores calculados (por ejemplo, recuento de eventos, ciudades o años) deben seguir calculándose desde una fuente única siempre que sea posible. No deben convertirse en cifras que haya que corregir manualmente en varios sitios.

## 4. Secuencia de implementación propuesta

### Paso A — Cerrar la base de eventos
1. Revisar la PR #5 completa y sus pruebas.
2. Resolver cualquier observación y acordar su integración antes de construir el editor de actuaciones.
3. Mantener `events.json` y el sincronizador como fuente única de datos de actuación.
4. Definir el archivo editorial paralelo indexado por ID de Bandsintown.

No se fusiona PR #5 automáticamente en esta fase.

### Paso B — Extraer contenido editorial de bajo riesgo
1. Crear esquemas tipados y validación para datos editoriales.
2. Migrar un bloque pequeño y representativo de `site.ts` y de una página.
3. Conectar la página a los nuevos datos sin cambiar estilos ni estructura.
4. Comparar compilación, rutas y apariencia.
5. Ampliar gradualmente al resto de páginas.

### Paso C — Biblioteca multimedia
1. Crear catálogo con IDs estables y referencias.
2. Inventariar referencias existentes para evitar medios huérfanos o borrados accidentales.
3. Añadir subida validada y generación de miniaturas.
4. Medir tiempos/tamaños de build y carga antes de fijar límites definitivos.
5. No incorporar almacenamiento externo hasta demostrar que el repositorio no es suficiente para el uso previsto.

### Paso D — Panel y publicación
1. Confirmar una opción mínima de alojamiento privado y autenticación.
2. No usar GitHub Pages para alojar el panel privado.
3. Autorizar operaciones de servidor limitadas al repositorio y a rutas concretas.
4. Guardar cambios en una rama y abrir PR.
5. Ejecutar validaciones/build y publicar solo después de aprobación.

## 5. Riesgos que deben evitarse

- Editar desde Manager los campos que el sincronizador de Bandsintown controla.
- Usar el ID del evento como dato editorial mutable o reemplazarlo al modificar el título.
- Borrar un archivo al quitarlo de una galería que lo reutiliza.
- Introducir imágenes sin dimensiones, alt o procesamiento.
- Precargar vídeos pesados en la carga inicial de la página.
- Migrar todas las páginas en un único cambio grande.
- Añadir un proveedor/servicio o dependencia sin comparar coste, límites y mantenimiento.
- Publicar automáticamente cambios que no hayan superado validación y revisión.

## 6. Siguiente entrega técnica

La siguiente PR de implementación no debería ser aún el panel online. Debería ser una migración piloto de datos editoriales, pequeña y reversible, en una rama separada:

- definir el esquema editorial inicial;
- añadir el archivo de contenido de un único bloque/página;
- adaptar el consumidor Astro manteniendo la apariencia actual;
- añadir validación automatizada;
- demostrar que el build sigue generando la web correctamente.

La elección del bloque piloto se hará tras cerrar la integración de PR #5. No migrar eventos, vídeos pesados ni todas las páginas en esta primera prueba.

## 7. Estado de seguridad de esta auditoría

Esta auditoría es documental. No modifica `main`, el contenido publicado, `events.json`, medios, dependencias ni workflows. No fusiona PR #5, #6 ni #7 y no despliega la web.
