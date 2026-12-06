# bb's closet — Próximos pasos

## Estado del despliegue (24-11-2026)

Fases 1–7 construidas en `develop` (ver [informe-noche.md](informe-noche.md)), pero **solo funcionan en local**. Estado de los entornos gratuitos:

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

El resto de pendientes (pruebas en móvil, fotos de prueba, licencia AGPL, fase 8) está en [informe-noche.md](informe-noche.md).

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

## Bugs a corregir (detectados por John en producción, 24-11-2026)

1. **Catálogo: llamadas repetidas a la API.** Al cambiar de categoría (hueco) o de "En uso" a "Archivadas" se vuelve a pedir todo, aunque no haya cambios. Debe cachearse en el front por combinación de filtros (hueco, tipo, marca, color, etiquetas, archivadas) y solo invalidarse al crear, editar, archivar o eliminar (hay un evento global `bbs:garment-changed`). Valorar `stale-while-revalidate` (p. ej. TanStack Query o SWR) o una caché por clave en el store de `features/catalog`.
2. **Descargar PNG en el móvil no lo guarda como foto.** Afecta a la exportación del collage (fase 6) y probablemente al PNG de "Recortar fotos". Sin verificar en el informe de la noche (Android e iPhone). A investigar: en móvil, usar `navigator.share({ files })` (hoja "Guardar imagen") en vez de un enlace `download`, que deja el archivo en Archivos/Descargas y no en Fotos.
3. **Subir varias fotos para recortar bloquea la app.** El recorte corre en el hilo principal (~9 s por foto en escritorio, más en móvil) y congela la interfaz mientras dura. Es el problema abierto nº 1 del informe de la noche. Objetivo: que el recorte no bloquee y se pueda seguir usando la app. Vías ya anotadas: Web Worker (en producción tardó ~60 s por foto, sin causa conocida), `next build --webpack`, worker propio como archivo estático, COOP/COEP o recorte en servidor (plan B).

**Estado a 14-11-2026:** documentación cerrada (spec v0.7, DESIGN, [screens.md](screens.md), architecture, database) y prototipo visual al día en `design/prototype/` (copia del artifact *BB's closet mobile prototype*). Prueba del recorte de fondo hecha en `pruebas/recorte/`. Nada de la app está construido todavía.

**Cambios del 14-11-2026:**
- Color de marca: rosa `#f0d7d7` solo como fondo; negro para texto, enlaces, bordes y foco (accesibilidad). En DESIGN.md.
- Vestidor en móvil: panel inferior de tres alturas con pantalla partida al extenderlo.
- Pantallas nuevas definidas y en el prototipo: elegir recortar / ya recortada, formulario mientras recorta, cola de recorte global y página de recorte en lote.
- Nuevo [screens.md](screens.md) con todas las pantallas; DESIGN.md solo guarda el sistema visual y sus componentes.
- Limitación aceptada: el recorte solo avanza con la app abierta.
- Se mantiene PWA (no React Native): gratis en Android e iPhone sin cuenta de desarrollador.

**Plan de construcción paso a paso:** [plan.md](plan.md) (9 fases, 58 pasos). Las dudas que salieron al escribirlo están resueltas (15-11-2026).

## Siguiente sesión, en orden

1. **Crear los proyectos:** Supabase (plan gratuito), Vercel (Hobby) y el repo de Next.js + TypeScript + Tailwind.
2. **Ejecutar el esquema** de [database.md](database.md) como migraciones en `supabase/`. Hay que escribir además:
   - Los datos semilla: tipos de prenda por hueco (los del spec) y valores de `size_weight` y `default_z` (los propone Claude y se ajustan viendo el collage).
   - Los dos triggers (crear `profiles` y borrar favoritos vacíos) y las políticas de integridad entre tablas.
   - En las políticas RLS, usar `(select auth.uid())` en lugar de `auth.uid()` por rendimiento.
3. **Construir por fases** (detalle en [architecture.md](architecture.md), sec. 9):
   1. Base: proyecto, tokens de [DESIGN.md](DESIGN.md), Supabase conectado, API propia (rutas de Next.js), textos ES/EN, PWA (`manifest` + icono).
   2. Cuentas: login (email + contraseña) y waitlist.
   3. Catálogo: subir prenda con recorte en cola, listar, filtrar, editar, archivar (también en lote), eliminar. Incluye la página de recorte en lote con descarga.
   4. Vestidor: lienzo (Konva), panel, colocación automática, aleatorios, candados, borrador local.
   5. Favoritos: guardar, listar, detalle con guardar / cancelar.
   6. Exportar a imagen.
   7. Ajustes y pulido.

## Pendiente menor

- **Archivar en lote** y **subida masiva** (aprobados 14-11-2026): definidos en [screens.md](screens.md) (4.2, 4.4 y 5.5) y en el prototipo.
- **Recorte:** medir el tiempo en móvil real; probar hilos (COOP/COEP) si hace falta; plan B, recortar en servidor (servicio de pago o servidor propio, p. ej. `rembg`), que además quitaría la limitación de tener la app abierta.
- **Copias de seguridad:** en standby, se añaden al final.
- **Modo inteligente** de combinación: después de la v1 (preguntas en [open-questions.md](open-questions.md)).
- **Dominio propio:** más adelante; de momento URL gratuita de Vercel.
- **Panel de gestión de usuarios, borrar cuenta y exportar datos:** al abrir la app al público. De momento las cuentas las crea John a mano en Supabase.
- **Prototipo:** las prendas son rectángulos de colores; el diseño real con recortes se verá distinto. El collage del prototipo se ve algo caótico y la composición automática debería ordenarlo. El recorte simulado tarda ~3 s (el real ~30 s).
