# Z4YLON Manager — diseño funcional y técnico

## Objetivo

Crear un gestor visual tipo hoja de cálculo/CRM para que el propietario pueda añadir, modificar, ordenar y retirar textos, fotografías, vídeos, galerías, eventos y destacados sin editar código.

Los dos objetivos prioritarios son inseparables:

1. **Edición sencilla:** una interfaz de tablas, filtros, fichas y formularios claros.
2. **Web rápida y robusta:** contenidos validados, medios optimizados durante la compilación, publicación controlada y recuperación de versiones.

El diseño público actual de Z4YLON debe conservarse. Esta iniciativa cambia cómo se gestionan los contenidos, no el aspecto de la web.

## Decisión funcional

Z4YLON Manager será una aplicación web privada, accesible desde navegador y desde distintos dispositivos. No dependerá del ordenador del usuario.

La experiencia tendrá dos vistas complementarias:

- **Tabla:** listado editable, búsqueda, filtros, ordenación y acciones por registro.
- **Ficha:** edición completa de un elemento, con sus textos, archivos multimedia y relaciones.

No se utilizará un archivo XLSX como base de datos. La interfaz imitará la facilidad de Excel, pero los datos se guardarán en formatos estructurados que Astro pueda consumir directamente.

## Fuentes de verdad y separación de responsabilidades

### Bandasintown: fuente de los datos de las actuaciones

Bandsintown for Artists seguirá siendo el origen de los datos propios de la actuación que ofrece la API:

- ID estable de Bandsintown.
- Fecha y hora.
- Nombre/título devuelto por la API.
- Venue.
- Ciudad, región y país.
- Descripción y lineup cuando estén disponibles.
- URL del evento y estado de venta cuando estén disponibles.

El proceso de sincronización/auditoría de Bandsintown (PR #5) debe seguir siendo independiente del panel editorial. El gestor no creará un segundo registro manual de una actuación ni escribirá sobre los campos sincronizados.

**Limitación conocida:** la API no devuelve necesariamente el histórico completo disponible en la exportación de Artist. El histórico local debe conservarse y la ausencia de un evento en una respuesta nunca será motivo suficiente para borrarlo.

### Z4YLON Manager: fuente de los metadatos editoriales

El contenido propio se almacenará aparte y se relacionará con cada actuación mediante el ID de Bandsintown:

- Crónica y texto editorial.
- Tipo de evento y etiquetas.
- Fotografías, carteles y vídeos asociados.
- Orden de galería.
- Imagen de portada elegida.
- Créditos y textos alternativos.
- Destacado y visibilidad editorial.
- Enlaces y documentación.

Si Bandsintown modifica fecha, título o local, se actualizan los datos sincronizados, pero se mantienen intactos los metadatos editoriales. Si un evento deja de aparecer en la API, permanece en el histórico y se genera una incidencia revisable; nunca se elimina automáticamente.

### Otros contenidos de la web

Los textos generales, páginas, secciones, galerías no ligadas a eventos, destacados y cronología tendrán una fuente editorial única, gestionable desde el panel. No se mantendrán copias editables duplicadas en componentes.

Los componentes Astro/React, las plantillas, los estilos, las reglas de presentación y la lógica de negocio permanecen en código. Los textos, selecciones, archivos, orden y configuración editorial pasan a datos.

## Apartados del panel

1. **Resumen:** estado de sincronización, borradores, incidencias, cambios pendientes y última publicación.
2. **Eventos:** tabla de actuaciones pasadas y próximas, filtros por fecha/ciudad/tipo/estado y acceso a la ficha editorial.
3. **Biblioteca multimedia:** subida, búsqueda, vista previa, título, descripción, texto alternativo, créditos, fecha y etiquetas.
4. **Galerías:** selección y orden de medios mediante referencias a la biblioteca, sin duplicar archivos.
5. **Destacados:** elegir elementos, imagen, texto, posición, visibilidad y periodo.
6. **Páginas y textos:** edición de los contenidos actuales mediante campos y bloques predefinidos.
7. **Secciones:** gestión de visibilidad y orden de secciones que ya dispongan de plantilla.
8. **Publicación:** resumen de cambios, validación, previsualización, creación de propuesta y estado de despliegue.

Crear un diseño o un tipo de bloque completamente nuevo seguirá requiriendo desarrollo. La gestión habitual de contenido existente no.

## Modelo de datos inicial

Los nombres y esquemas definitivos se ajustarán al inventario completo antes de migrar datos. Separación conceptual propuesta:

- `events.json`: datos sincronizados de Bandsintown; no editable desde el gestor.
- `event-content.json`: metadatos editoriales por ID de Bandsintown.
- `media.json`: catálogo de archivos con IDs estables y metadatos.
- `pages.json` y/o archivos por página: textos y bloques ordenados.
- `sections.json`: secciones habilitadas, orden y plantilla asignada.
- `highlights.json`: selecciones y orden de destacados.

No se crearán estos archivos ni se migrarán datos hasta comprobar los consumidores actuales y diseñar una migración reversible. Evitar duplicar información que ya tenga una fuente fiable.

## Biblioteca y rendimiento multimedia

- Las imágenes nuevas deberán pasar por validación y por el procesamiento de imágenes de Astro durante el build.
- Mantener la optimización actual basada en Astro cuando sea posible; no sustituirla por imágenes originales servidas sin procesar.
- Generar derivados responsive y formatos modernos (WebP/AVIF) en compilación, con dimensiones y calidad adecuadas.
- Los vídeos deben usar póster/miniatura, carga diferida y controles nativos; no descargar el vídeo hasta que el visitante lo reproduzca.
- Cada archivo tendrá un ID estable. Galerías y páginas referencian ese ID; quitar un medio de una galería no borra el archivo.
- No subir ni borrar en bloque originales pesados sin inventariar tamaño, formato, uso y efecto en el historial Git.
- Definir límites de subida después de medir los medios existentes y probar el flujo de compilación. Evitar que Git se convierta en un depósito ilimitado de vídeo original.
- La eliminación física de un archivo requerirá comprobar todas sus referencias y confirmación explícita.

## Conexión online con GitHub

GitHub seguirá siendo la fuente central y el historial de versiones. El panel no debe almacenar una copia independiente de los contenidos ni requerir que el PC del usuario esté encendido.

GitHub Pages solo sirve la web estática; no puede alojar por sí solo un panel privado con operaciones de escritura seguras. Para que Manager funcione desde cualquier dispositivo hace falta una pequeña capa de servidor/API privada que:

- gestione la sesión y autorización;
- se autentique con GitHub mediante una GitHub App o mecanismo equivalente de servidor;
- mantenga las credenciales exclusivamente en el servidor;
- limite operaciones al repositorio y rutas permitidas;
- valide contenido y archivos antes de escribir;
- cree ramas y pull requests, sin escribir directamente en `main`.

La elección del alojamiento de esa pequeña capa queda pendiente de comparar opciones sencillas, coste, límites, seguridad y mantenimiento. No seleccionar un proveedor ni añadir dependencias hasta justificarlo. No guardar tokens de GitHub en JavaScript, localStorage, archivos públicos ni en el repositorio.

## Flujo de edición y publicación

1. El usuario inicia sesión en Z4YLON Manager desde cualquier dispositivo.
2. El panel carga los datos del repositorio y el estado de sincronización.
3. El usuario edita tablas/fichas y sube medios en el apartado correspondiente.
4. El panel valida los campos, las referencias y los archivos.
5. Al guardar, crea/actualiza una rama de trabajo y prepara un resumen de cambios.
6. GitHub Actions ejecuta validaciones y `astro check`/build.
7. Se ofrece una previsualización cuando sea viable.
8. El usuario revisa y aprueba la pull request.
9. Al integrarse en `main`, el workflow actual de GitHub Pages publica la web.
10. El panel muestra el resultado del despliegue y permite localizar la versión anterior para revertir.

Guardar un borrador no publica. Una compilación fallida bloquea la publicación. No se hará merge automático en la primera versión.

## Seguridad y protección de datos

- Panel privado; ninguna ruta pública oculta se considerará autenticación.
- Autorización en servidor y permisos mínimos.
- Sin secretos en el navegador.
- Validar MIME real, extensión, tamaño, nombre y contenido de archivos.
- Bloquear rutas arbitrarias, path traversal, archivos ejecutables y endpoints genéricos de filesystem.
- Limitar las operaciones a esquemas y directorios expresamente permitidos.
- Evitar sobrescrituras silenciosas y detectar conflictos si cambió el repositorio desde que se abrió una ficha.
- Confirmación para operaciones destructivas.
- Historial Git y recuperación mediante commits/PR.
- Mantener Actions con permisos mínimos necesarios.

## Plan de trabajo

### Fase 1 — Auditoría y modelo (sin cambios en producción)
- Revisar páginas, componentes y datos que aún contienen contenido editorial.
- Identificar cada campo y su consumidor.
- Inventariar medios, tamaños, formatos y referencias.
- Revisar el estado final de PR #5 y cómo se fusionará la fuente Bandsintown con los metadatos editoriales.
- Cerrar modelo de datos y decisión de alojamiento/autenticación del panel.

### Fase 2 — Fundamentos de contenido (migración pequeña y reversible)
- Añadir esquemas y validaciones sin cambiar el diseño.
- Separar un primer conjunto de textos/metadatos.
- Mantener compatibilidad con los componentes actuales.
- Comparar build, rutas y apariencia antes/después.

### Fase 3 — Panel de gestión
- Implementar tabla, fichas y biblioteca multimedia.
- Añadir autenticación segura y conexión a GitHub.
- Guardar mediante ramas/PR.
- Añadir borradores, validación y previsualización.

### Fase 4 — Integración completa
- Conectar los metadatos editoriales al ID de Bandsintown.
- Incorporar páginas, galerías, secciones y destacados.
- Completar la bandeja de incidencias de auditoría sin automatizar borrados.

### Fase 5 — Pruebas y publicación
- Validar móvil/escritorio, SEO, sitemap, accesibilidad y rendimiento.
- Probar altas, modificaciones, ausencias y cancelaciones de eventos.
- Probar subida, sustitución, reutilización y retirada de medios.
- Probar restauración y bloqueo de despliegue ante errores.

## Criterios de aceptación

El trabajo no se considerará terminado hasta demostrar que el usuario puede:

- añadir, editar, sustituir y retirar fotos, vídeos y textos sin tocar código;
- gestionar una actuación desde Bandsintown sin volver a crearla manualmente en Manager;
- añadir contenido editorial a una actuación y conservarlo cuando cambien los datos sincronizados;
- reutilizar un archivo en distintas galerías sin duplicarlo;
- crear y ordenar destacados y bloques de contenido disponibles;
- guardar borradores, revisar cambios y publicar de forma controlada;
- recuperar versiones anteriores;
- hacerlo desde otro dispositivo sin depender de su PC;
- mantener la web visualmente igual y sin regresiones de velocidad.

## Estado y límites de esta propuesta

Este documento define el diseño revisado. No implementa todavía la aplicación, no modifica `main`, no altera el workflow de despliegue, no toca `events.json`, no fusiona PR #5 ni PR #6 y no publica la web.

La PR #6 se conserva como inventario y antecedente. Esta propuesta la corrige en el punto de acceso al panel: el objetivo elegido ahora es un gestor web privado, no una aplicación exclusivamente local.
