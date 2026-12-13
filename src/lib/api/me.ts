// GET /api/me compartido (paso 7.6): lo piden la cola de recorte
// (QueueProvider), el vestidor y Ajustes. Con esta caché de la promesa sale
// una sola petición al entrar y no se repite al volver a Ajustes: el perfil
// solo cambia con los PATCH de esta misma app, que la invalidan
// (invalidateMe). Un fallo no se guarda (el siguiente intento vuelve a
// pedir). Cerrar sesión recarga la página y la vacía.
import { apiFetch } from "./client";
import type { Me } from "./types";

/** Vida de la respuesta compartida (por si se cambia el perfil en otro dispositivo). */
export const ME_CACHE_TTL_MS = 10 * 60 * 1000;

let cached: { at: number; promise: Promise<Me> } | null = null;

export function getMe(now: () => number = Date.now): Promise<Me> {
  if (cached && now() - cached.at < ME_CACHE_TTL_MS) return cached.promise;
  const entry = { at: now(), promise: apiFetch<Me>("/api/me") };
  cached = entry;
  entry.promise.catch(() => {
    if (cached === entry) cached = null;
  });
  return entry.promise;
}

/** Olvida la respuesta compartida (tras cambiar el perfil, o en tests). */
export function invalidateMe(): void {
  cached = null;
}
