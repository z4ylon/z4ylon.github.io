# Z4YLON CMS — inventario y arquitectura inicial

## Estado de esta PR

**PR de diseño e inventario. No implementa todavía el panel ni modifica la web.**

Esta rama es independiente de `feat/bandsintown-safe-sync` (PR #5). Parte de `main` y no incluye cambios de la sincronización de Bandsintown.

Objetivo: definir una administración de contenidos propia para Z4YLON, sin incorporar CMS, CRM, almacenamiento ni servicios de terceros, y sin alterar la apariencia actual de la web.

## Requisitos que no se negocian

1. Mantener el diseño, la navegación, las tipografías, los colores, los componentes visuales y el comportamiento responsive actuales.
2. El contenido editorial habitual debe poder gestionarse sin editar código: textos, imágenes, vídeos, galerías, destacados, orden, páginas y secciones.
3. No duplicar fuentes de verdad. Cada dato debe tener una fuente principal.
4. Separar contenido, presentación y reglas de negocio.
5. Guardar borradores y validar antes de publicar.
6. Conservar versiones y permitir recuperación.
7. No exponer tokens, claves ni credenciales en el navegador o en archivos públicos.
8. No borrar eventos por ausencias de Bandsintown ni mezclar la gestión editorial con la sincronización.
9. No añadir dependencias de terceros ni paquetes nuevos sin una justificación y aprobación explícitas.
10. No modificar `main`, publicar ni fusionar esta PR sin autorización expresa.

## Inventario inicial de `main`

Auditoría estática del árbol y de los archivos principales del repositorio:

| Área | Ubicación actual | Observación |
|---|---|---|
| Configuración de identidad y textos | `src/data/site.ts` | Ya centraliza buena parte del contenido, pero mezcla textos, navegación, estadísticas, FAQs, servicios, equipo, sesiones y otros datos. |
| Eventos | `src/data/events.json`, `src/lib/events.ts` | Existe un histórico JSON y lógica específica de Bandsintown. Debe conservarse la separación entre fuente sincronizada y metadatos editoriales. |
| Imágenes | `src/assets/**`, `src/lib/media.ts` | Las imágenes se descubren con `import.meta.glob` y se procesan con Astro. Las rutas se referencian desde código. |
| Vídeos | `public/media/**` | Archivos servidos como estáticos. Hay vídeos de varios MB y al menos uno supera 34 MB. |
| Galería | `src/components/react/MediaGallery.tsx` | Componente reutilizable que ya admite imágenes y vídeos; recibe los elementos desde sus páginas consumidoras. |
| Páginas | `src/pages/*.astro` | La estructura visual está en componentes/páginas; algunas secciones y contenidos están definidos directamente en los archivos. |
| Estilos | `src/styles/**` y estilos de página/componente | Deben permanecer como capa de presentación, no convertirse en contenido editable. |
| Publicación | `.github/workflows/deploy.yml` | Astro se compila como sitio estático y se publica mediante GitHub Pages. |
| Dependencias | `package.json` | Astro + React; no hay un CMS ni servidor de administración instalado. |

### Hallazgos relevantes

- La web es una aplicación estática Astro/React. GitHub Pages no ejecuta un backend privado ni proporciona por sí mismo una sesión de administración para una aplicación propia.
- `src/data/site.ts` ya es un primer paso hacia la centralización, pero todavía contiene datos editoriales en TypeScript y no ofrece una interfaz de edición.
- `src/lib/media.ts` aprovecha el procesamiento de imágenes de Astro en compilación. Cambiar a rutas dinámicas de contenido requiere diseñar con cuidado la generación de miniaturas y formatos para no perder optimización ni provocar regresiones visuales.
- `MediaGallery` es reutilizable y debería mantenerse; el trabajo principal consiste en desacoplar sus datos de las páginas.
- El repositorio incluye medios pesados. Git no debe convertirse en un depósito indiscriminado de vídeos originales o material bruto.
- El contenido de eventos sincronizado desde Bandsintown no debe mezclarse con los campos editoriales propios (galerías, crónicas, etiquetas, selección de portada, etc.).

## Decisión de seguridad propuesta

### No alojar el panel de administración en GitHub Pages

GitHub Pages sirve contenido público. Ocultar una ruta, añadir una contraseña en JavaScript o guardar un token en el navegador no constituye autenticación segura.

### Primera opción a implementar: administrador local, privado y conectado al repositorio

Construir una pequeña aplicación de administración que se ejecute en el propio ordenador del usuario:

- Interfaz web local para editar contenido y cargar medios.
- Servidor local ligado exclusivamente a `127.0.0.1` (no accesible desde Internet ni desde la red local).
- Sin tokens de GitHub en el navegador.
- Escritura de archivos dentro de una copia de trabajo local del repositorio.
- Uso de Git instalado y de las credenciales ya configuradas en el equipo para crear una rama y enviar los cambios a GitHub.
- Cambios propuestos mediante una rama/PR; GitHub Actions valida y construye una previsualización antes de integrar.
- Sin servicio externo, base de datos remota, CMS SaaS ni API de terceros.

La aplicación local no debe implementar endpoints genéricos de lectura/escritura de archivos, aceptar rutas arbitrarias ni escuchar en interfaces de red públicas. Solo podrá modificar las rutas de contenido y medios expresamente permitidas. Las cargas deberán validar tipo, extensión, tamaño y nombre; nunca ejecutar archivos subidos.

### Limitación que debe aceptarse

Esta solución administra desde el ordenador donde está instalado el repositorio. No ofrece un panel privado accesible desde cualquier dispositivo. Conseguir administración web remota con autenticación y almacenamiento sin servidor requeriría infraestructura adicional; no se añadirá sin una decisión explícita.

## Modelo de contenido propuesto

El modelo definitivo se cerrará tras revisar todos los consumidores de contenido, pero debe separar al menos:

- **Eventos:** identidad y datos sincronizados de Bandsintown.
- **Metadatos editoriales de eventos:** crónica, tipo, etiquetas, galería asociada, enlaces, material promocional y selección de destacados.
- **Biblioteca multimedia:** identificador estable, archivo, tipo, texto alternativo, título, descripción, fecha, créditos, etiquetas y relaciones con eventos/secciones.
- **Páginas:** slug, título SEO, descripción, estado borrador/publicado y bloques ordenados.
- **Secciones:** identidad, ruta, plantilla disponible, visibilidad y orden de navegación.
- **Bloques:** tipos reutilizables con esquema validado (texto, imagen, galería, vídeo, imagen+texto, listado de eventos, estadísticas, etc.).
- **Configuración editorial:** destacados, orden y visibilidad.

No se deben duplicar los datos de Bandsintown dentro del CMS. Los metadatos editoriales se relacionarán mediante el ID estable del evento.

## Medios: política inicial

- Mantener los medios web optimizados que ya existen.
- No subir originales de vídeo grandes al repositorio por defecto.
- Definir límites de tamaño y formatos permitidos.
- Generar derivados web cuando sea técnicamente viable durante el proceso local o de compilación.
- No eliminar ni sobrescribir originales al generar versiones optimizadas.
- Conservar nombres/IDs estables para que reorganizar una galería no rompa referencias.
- Revisar el tamaño total del repositorio antes de migrar el material existente.

La política final de almacenamiento se aprobará después de inventariar tamaños, formatos y referencias actuales. No se moverán ni eliminarán medios en esta fase.

## Fases de implementación

### Fase 0 — Inventario y diseño (esta PR)

- Registrar arquitectura y restricciones.
- Confirmar modelo de contenido.
- No modificar páginas, estilos, datos de producción ni workflows.

### Fase 1 — Fundamentos de contenido

- Definir esquemas y validaciones.
- Migrar primero un conjunto pequeño y reversible de contenido.
- Mantener compatibilidad con los componentes actuales.
- Comparar el HTML y la apariencia antes/después.

### Fase 2 — Administrador local

- Biblioteca multimedia y metadatos.
- Gestión de eventos y destacados.
- Editor de textos y bloques existentes.
- Borradores, validación, previsualización y creación de PR.

### Fase 3 — Páginas y secciones configurables

- Reutilizar plantillas visuales actuales.
- Crear y ordenar secciones mediante configuración.
- Permitir nuevas páginas a partir de bloques ya implementados.
- Los nuevos diseños o tipos de bloque seguirán requiriendo desarrollo una sola vez.

### Fase 4 — Integración y regresión

- Integrar cuidadosamente con la sincronización de Bandsintown (PR #5), sin mezclar responsabilidades.
- Comprobar SEO, rutas, sitemap, accesibilidad, rendimiento, responsive y galería.
- Validar que el diseño público no cambia.
- Mantener rollback sencillo.

## Criterios de aceptación

El CMS no se considerará terminado hasta que se demuestre que se puede:

- Añadir, editar y retirar contenido habitual sin abrir archivos de código.
- Subir una fotografía, asociarla a un evento y reutilizarla en más de una sección.
- Incorporar un vídeo sin editar componentes.
- Activar, desactivar y ordenar eventos destacados.
- Crear una página o sección nueva usando plantillas y bloques ya disponibles.
- Guardar borradores y previsualizar antes de publicar.
- Recuperar una versión anterior.
- Validar cargas y contenido para evitar rutas rotas y archivos inseguros.
- Ejecutar la administración sin publicar accidentalmente ni exponer credenciales.
- Mantener exactamente la apariencia actual cuando solo cambia el contenido.

## Alcance de esta PR

Esta PR añade únicamente este documento de inventario y arquitectura. No añade dependencias, no cambia el build, no toca `events.json`, no altera la sincronización de Bandsintown y no modifica la web publicada.
