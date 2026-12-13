@AGENTS.md

# bb's closet

PWA para catalogar la ropa de una persona y montar outfits en un vestidor tipo _dress-up_. Next.js + TypeScript + Tailwind, Supabase (Postgres + Auth + Storage), Vercel. Todo en planes gratuitos. Docs y commits en castellano.

## Qué leer según la tarea (doc-ai/)

- Qué hace la app, dominio y reglas → `doc-ai/spec.md`
- Una pantalla concreta, sus estados y textos → `doc-ai/screens.md`
- Colores, tipografía y componentes → `doc-ai/DESIGN.md`
- Stack, flujos y estructura del código → `doc-ai/architecture.md`
- Tablas, columnas y RLS → `doc-ai/database.md`
- Qué falta: bugs, mejoras y estado del despliegue → `doc-ai/next-steps.md`
- Decisiones abiertas o tomadas → `doc-ai/open-questions.md`
- Una feature nueva → `doc-ai/features/NNN-nombre/spec.md` (índice en `features/README.md`)
- `doc-ai/archive/` es histórico (plan v1, informe de la noche): ábrelo solo si hace falta.
- Prototipo visual navegable: `design/prototype/` (fuera de doc-ai, no es documentación).

Lee solo el documento que toque, no todos.

## Comandos

- `npm run dev` · `npm run build`
- `npm run lint` · `npm run typecheck` · `npm test` (vitest, `src/**/*.test.ts(x)`)
- `npm run check:messages` (claves de `es.json` y `en.json` iguales) · `npm run format`
- `npm run gen:types` tras cambiar migraciones de `supabase/migrations/`

## Reglas que no salen del código

- Ramas: se trabaja en `develop`; `main` es producción. No tocar `main` sin que lo diga John.
- Ningún texto visible en el código: todo en `src/messages/es.json` y `en.json`.
- Rosa `#f0d7d7` solo como fondo; texto, enlaces, bordes y foco en negro `#1d1d1f`.
- El navegador habla con Supabase solo para iniciar sesión y subir archivos con URL firmada; datos y lecturas pasan por `src/app/api/`.
- RLS en todas las tablas de usuario, con `(select auth.uid())`.
- Móvil primero: probar a 402 px, luego 834 y 1280.
- Claves, tokens, paneles y cuentas los hace John; Claude no los introduce.
- Feedback de la clienta (llega por WhatsApp): proponer los cambios a la documentación y aplicarlos solo tras el OK de John.
- Al cambiar requisitos, esquema o pantallas, actualizar el doc de doc-ai que corresponda en el mismo commit.
