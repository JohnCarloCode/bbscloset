# bb's closet — Próximos pasos antes de construir (histórico)

Sacado de next-steps.md el 13-12-2026. Ya está todo hecho.

**Estado a 14-11-2026:** documentación cerrada (spec v0.7, DESIGN, [screens.md](../screens.md), architecture, database) y prototipo visual al día en `design/prototype/` (hoy en la raíz del repo) (copia del artifact *BB's closet mobile prototype*). Prueba del recorte de fondo hecha en `pruebas/recorte/`. Nada de la app está construido todavía.

**Cambios del 14-11-2026:**
- Color de marca: rosa `#f0d7d7` solo como fondo; negro para texto, enlaces, bordes y foco (accesibilidad). En DESIGN.md.
- Vestidor en móvil: panel inferior de tres alturas con pantalla partida al extenderlo.
- Pantallas nuevas definidas y en el prototipo: elegir recortar / ya recortada, formulario mientras recorta, cola de recorte global y página de recorte en lote.
- Nuevo [screens.md](../screens.md) con todas las pantallas; DESIGN.md solo guarda el sistema visual y sus componentes.
- Limitación aceptada: el recorte solo avanza con la app abierta.
- Se mantiene PWA (no React Native): gratis en Android e iPhone sin cuenta de desarrollador.

**Plan de construcción paso a paso:** [plan.md](plan-v1.md) (9 fases, 58 pasos). Las dudas que salieron al escribirlo están resueltas (15-11-2026).

## Siguiente sesión, en orden

1. **Crear los proyectos:** Supabase (plan gratuito), Vercel (Hobby) y el repo de Next.js + TypeScript + Tailwind.
2. **Ejecutar el esquema** de [database.md](../database.md) como migraciones en `supabase/`. Hay que escribir además:
   - Los datos semilla: tipos de prenda por hueco (los del spec) y valores de `size_weight` y `default_z` (los propone Claude y se ajustan viendo el collage).
   - Los dos triggers (crear `profiles` y borrar favoritos vacíos) y las políticas de integridad entre tablas.
   - En las políticas RLS, usar `(select auth.uid())` en lugar de `auth.uid()` por rendimiento.
3. **Construir por fases** (detalle en [architecture.md](../architecture.md), sec. 9):
   1. Base: proyecto, tokens de [DESIGN.md](../DESIGN.md), Supabase conectado, API propia (rutas de Next.js), textos ES/EN, PWA (`manifest` + icono).
   2. Cuentas: login (email + contraseña) y waitlist.
   3. Catálogo: subir prenda con recorte en cola, listar, filtrar, editar, archivar (también en lote), eliminar. Incluye la página de recorte en lote con descarga.
   4. Vestidor: lienzo (Konva), panel, colocación automática, aleatorios, candados, borrador local.
   5. Favoritos: guardar, listar, detalle con guardar / cancelar.
   6. Exportar a imagen.
   7. Ajustes y pulido.
