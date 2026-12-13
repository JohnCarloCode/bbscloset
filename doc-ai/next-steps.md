# bb's closet — Próximos pasos

## Estado del despliegue (24-11-2026)

Fases 1–7 construidas en `develop` (ver [informe-noche.md](archive/informe-noche.md)), pero **solo funcionan en local**. Estado de los entornos gratuitos:

- **Supabase** (`pongfseghyxvagviamau`, plan gratuito, Frankfurt): sano, con las migraciones 0001–0007. **Faltan 0008 y 0009.**
- **Vercel** (proyecto `bbscloset`, Hobby): conectado al repo, con preview de `develop`. **Sin variables de entorno.**

**Falta para tener el entorno de desarrollo subido** (lo hace John: Claude no puede introducir claves ni crear tokens):

1. En Vercel → *Settings → Environment Variables*, añadir en *Production* y *Preview*:
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://pongfseghyxvagviamau.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = la anon key (la pública, no la `service_role`).
2. Aplicar las migraciones nuevas: `supabase login`, `supabase link --project-ref pongfseghyxvagviamau` (pide la contraseña de la BD) y `supabase db push`. Los comandos de login y link los ejecuta John; el `db push` puede hacerlo Claude.
3. Redeploy del preview de `develop` para que coja las variables.
4. Supabase → *Authentication → URL Configuration*: añadir la URL del preview y `/reset-password` en *Redirect URLs*; pegar la plantilla de email de recuperar contraseña (`supabase/README.md`).
5. Crear un usuario de prueba (*Authentication → Users → Add user*, "auto confirm").
6. Comprobar en el preview: `/login` carga y `/api/me` da 401.

El resto de pendientes (pruebas en móvil, fotos de prueba, licencia AGPL, fase 8) está en [informe-noche.md](archive/informe-noche.md).

## Mejoras y features pedidas por John (26-11-2026)

1. **Varios colores por prenda (0, 1 o N).** Hoy una prenda tiene un solo color (`color_hex` + `color_family`) con un selector tipo termostato (`react-colorful`) que funciona mal. Propuesta:
   - Lista de colores de la prenda, cada uno con su muestra; botón **"Añadir color"** que añade un input de color como el actual, con **campo para escribir el hex**. Se puede quitar cada color. 0 colores = sin color.
   - Caso de uso: una prenda negra con detalles amarillos lleva los dos.
   - Mejorar la usabilidad del selector (el actual "funciona muy mal").
   - **Impacto a decidir:** el esquema solo guarda un color. Hace falta guardar varios (p. ej. una lista de hex y de familias por prenda, o una tabla aparte) y ajustar `database.md`, spec 2.3, `colorFamily`, el filtro de color del catálogo (coincidir con cualquiera de sus colores) y la migración de lo ya guardado.
2. **Tipo de prenda en dos pasos (añadir y editar).** Hoy los chips de tipo salen todos expandidos y ocupan mucho. Propuesta:
   - Mostrar primero solo las **pills de hueco** (Capa base, Capa media, etc.).
   - Al tocar un hueco, se despliegan **sus tipos** (camiseta, camisa…), no todos a la vez.
   - Al elegir un tipo, el formulario **baja solo al siguiente paso** (nombre, temporada, color…).
   - Aplica a `GarmentForm` en los modos `add`, `edit` y `review` (`TypeChips`).

## Ideas futuras

- **Probador virtual (06-12-2026):** vestir al usuario con IA usando las prendas de su armario. Investigado (mercado, técnica, coste y privacidad), sin aprobar. Siguiente paso: prueba manual sin código. Ver [features/001-probador-virtual/spec.md](features/001-probador-virtual/spec.md).

## Bugs a corregir (detectados por John en producción, 24-11-2026)

1. **Catálogo: llamadas repetidas a la API.** Al cambiar de categoría (hueco) o de "En uso" a "Archivadas" se vuelve a pedir todo, aunque no haya cambios. Debe cachearse en el front por combinación de filtros (hueco, tipo, marca, color, etiquetas, archivadas) y solo invalidarse al crear, editar, archivar o eliminar (hay un evento global `bbs:garment-changed`). Valorar `stale-while-revalidate` (p. ej. TanStack Query o SWR) o una caché por clave en el store de `features/catalog`.
2. **Descargar PNG en el móvil no lo guarda como foto.** Afecta a la exportación del collage (fase 6) y probablemente al PNG de "Recortar fotos". Sin verificar en el informe de la noche (Android e iPhone). A investigar: en móvil, usar `navigator.share({ files })` (hoja "Guardar imagen") en vez de un enlace `download`, que deja el archivo en Archivos/Descargas y no en Fotos.
3. **Subir varias fotos para recortar bloquea la app.** El recorte corre en el hilo principal (~9 s por foto en escritorio, más en móvil) y congela la interfaz mientras dura. Es el problema abierto nº 1 del informe de la noche. Objetivo: que el recorte no bloquee y se pueda seguir usando la app. Vías ya anotadas: Web Worker (en producción tardó ~60 s por foto, sin causa conocida), `next build --webpack`, worker propio como archivo estático, COOP/COEP o recorte en servidor (plan B).

## Pendiente menor

- **Archivar en lote** y **subida masiva** (aprobados 14-11-2026): definidos en [screens.md](screens.md) (4.2, 4.4 y 5.5) y en el prototipo.
- **Recorte:** medir el tiempo en móvil real; probar hilos (COOP/COEP) si hace falta; plan B, recortar en servidor (servicio de pago o servidor propio, p. ej. `rembg`), que además quitaría la limitación de tener la app abierta.
- **Copias de seguridad:** en standby, se añaden al final.
- **Modo inteligente** de combinación: después de la v1 (preguntas en [open-questions.md](open-questions.md)).
- **Dominio propio:** más adelante; de momento URL gratuita de Vercel.
- **Panel de gestión de usuarios, borrar cuenta y exportar datos:** al abrir la app al público. De momento las cuentas las crea John a mano en Supabase.
- **Prototipo:** las prendas son rectángulos de colores; el diseño real con recortes se verá distinto. El collage del prototipo se ve algo caótico y la composición automática debería ordenarlo. El recorte simulado tarda ~3 s (el real ~30 s).

## Después de la v1

En el orden en que probablemente hagan falta:

1. **Modo inteligente de combinación** — preguntas abiertas en [open-questions.md](open-questions.md); se diseña con el armario lleno.
2. **Recorte en servidor (plan B)** — si el recorte en móvil resulta lento o frágil: servicio externo de pago o `rembg` en un servidor propio; quitaría la limitación de tener la app abierta. Alternativa intermedia: hilos con COOP/COEP (ver 3.14).
3. **Copias de seguridad** — script que exporte base y fotos fuera de Supabase; destino por decidir.
4. **Dominio propio** — hoy URL gratuita de Vercel.
5. **Panel de usuarios / rol admin** — mientras tanto, waitlist e invitaciones desde el panel de Supabase.
6. **Borrar cuenta y exportar datos** — al abrir la app al público (también revisar el plan Hobby de Vercel, que es solo para uso personal).
7. **Proveedor de correo** — para confirmar la waitlist y mejorar el email de reseteo.
8. **Marca como tabla** — si hace falta renombrar en masa o mostrar logos.

Riesgos conocidos y decisiones de John del 15-11-2026: en [archive/plan-v1.md](archive/plan-v1.md).
