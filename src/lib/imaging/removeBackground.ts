// Quitar el fondo en el navegador (architecture.md 4.1 paso 3 y sec. 8).
//
// Camino normal: un Web Worker estático (public/bg-removal/worker.mjs, cliente
// en cutoutWorker.ts) con onnxruntime-web servido desde nuestro origen.
// - Modelo ISNet en fp16 (88 MB, de la CDN de img.ly), el mismo en GPU y CPU.
// - Con WebGPU: ~0,6 s por foto en un Mac M1.
// - Sin WebGPU, o si la GPU falla: wasm en CPU dentro del mismo worker
//   (~9 s por foto en un M1, un solo hilo).
// - La página no se bloquea en ningún caso: la inferencia va fuera del hilo
//   principal y la barra de progreso avanza con un temporizador.
// - Medidas y decisiones: pruebas/recorte/resultados-webgpu.md.
//
// Último recurso: @imgly/background-removal en el hilo principal (lo que había
// hasta el paso 3.14). Solo se usa si el navegador no admite el worker o si
// este no arranca o se cae; bloquea la página mientras infiere.
// - El módulo (y onnxruntime-web) se carga con import() dinámico solo cuando
//   hace falta: va en un chunk aparte, fuera del bundle inicial.
// - Modelo isnet_quint8 en CPU (deja más restos que el fp16); modelo y wasm
//   salen de la CDN de img.ly.
//
// Para pruebas: localStorage["bbs:cutout"] = "cpu" fuerza la CPU en el worker
// y "main" fuerza el camino antiguo en el hilo principal.
import {
  CUTOUT_STALLED,
  CutoutWorkerError,
  cancelCutoutWorker,
  cutInWorker,
  cutoutWorkerSupported,
  initCutoutWorker,
  type CutoutBackend,
  type CutoutForce,
} from "./cutoutWorker";
import { ImagingError } from "./errors";

type Imgly = typeof import("@imgly/background-removal");

export type CutoutProgress =
  /** Descarga del modelo/runtime ("Preparando el recorte (solo la primera vez)…"). */
  | { stage: "preparing"; fraction: number | null }
  /** Recorte en marcha ("Quitando el fondo… 45 %"). */
  | { stage: "cutting"; fraction: number };

export type OnCutoutProgress = (progress: CutoutProgress) => void;

type ImglyProgress = (key: string, current: number, total: number) => void;

/** Duración esperada de la inferencia hasta medir la primera (sec. 8: 26–35 s). */
const DEFAULT_INFERENCE_MS = 30_000;
const TICK_MS = 250;

/**
 * Fracción estimada del recorte (pura). La librería solo avisa en 4 pasos y
 * la inferencia es casi todo el tiempo, así que durante ella se avanza por
 * tiempo transcurrido frente a la última duración medida, sin pasar de 0,9.
 */
export function estimateCutFraction(elapsedMs: number, expectedMs: number): number {
  const k = expectedMs > 0 ? elapsedMs / expectedMs : 0;
  return Math.min(0.9, 0.05 + 0.85 * Math.max(0, k));
}

/** Suma el progreso de varios archivos descargados (pura). null si aún no hay totales. */
export function downloadFraction(files: Map<string, { loaded: number; total: number }>) {
  let loaded = 0;
  let total = 0;
  for (const f of files.values()) {
    loaded += f.loaded;
    total += f.total;
  }
  return total > 0 ? Math.min(1, loaded / total) : null;
}

// ───────── Último recurso: img.ly en el hilo principal ─────────

let modulePromise: Promise<Imgly> | null = null;
let legacyReady = false;
let lastInferenceMs = DEFAULT_INFERENCE_MS;
// La librería memoiza la sesión por JSON de la configuración, también si
// falla: tras un fallo cambiamos `fetchArgs` para forzar un intento nuevo.
let attempt = 0;

// La memoización guarda la configuración de la primera llamada, `progress`
// incluido (el JSON no lo distingue): sin este relevo, el progreso de cada
// recorte iba al callback de la precarga. Se le pasa siempre el mismo relevo,
// que avisa al callback de la tarea en curso (paso 3.14).
let currentProgress: ImglyProgress | null = null;
const progressRelay: ImglyProgress = (key, current, total) =>
  currentProgress?.(key, current, total);

function config() {
  return {
    model: "isnet_quint8" as const,
    device: "cpu" as const,
    output: { format: "image/png" as const },
    fetchArgs: attempt ? { cache: "reload" as const, attempt } : {},
    progress: progressRelay,
  };
}

function loadModule(): Promise<Imgly> {
  modulePromise ??= import("@imgly/background-removal").catch((err) => {
    modulePromise = null;
    throw err;
  });
  return modulePromise;
}

async function legacyPreload(onProgress?: OnCutoutProgress): Promise<void> {
  if (legacyReady) return;
  const files = new Map<string, { loaded: number; total: number }>();
  onProgress?.({ stage: "preparing", fraction: null });
  try {
    const imgly = await loadModule();
    currentProgress = (key, current, total) => {
      if (!key.startsWith("fetch:")) return;
      files.set(key, { loaded: current, total });
      onProgress?.({ stage: "preparing", fraction: downloadFraction(files) });
    };
    await imgly.preload(config());
    legacyReady = true;
  } catch (cause) {
    attempt++;
    throw new ImagingError("model_load_failed", { cause });
  } finally {
    currentProgress = null;
  }
}

async function legacyRemove(blob: Blob, onProgress?: OnCutoutProgress): Promise<Blob> {
  await legacyPreload(onProgress);
  const imgly = await loadModule();

  let fraction = 0;
  const report = (f: number) => {
    fraction = Math.max(fraction, f);
    onProgress?.({ stage: "cutting", fraction });
  };
  let inferenceStart = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const stopTimer = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  report(0);
  try {
    currentProgress = (key) => {
      if (key === "compute:inference") {
        inferenceStart = performance.now();
        report(estimateCutFraction(0, lastInferenceMs));
        timer = setInterval(
          () => report(estimateCutFraction(performance.now() - inferenceStart, lastInferenceMs)),
          TICK_MS,
        );
      } else if (key === "compute:mask") {
        stopTimer();
        if (inferenceStart) lastInferenceMs = performance.now() - inferenceStart;
        report(0.95);
      }
    };
    const out = await imgly.removeBackground(blob, config());
    report(1);
    return out;
  } catch (cause) {
    throw new ImagingError("cut_failed", { cause });
  } finally {
    currentProgress = null;
    stopTimer();
  }
}

// ───────── Camino normal: worker estático (WebGPU o CPU) ─────────

/** Duración esperada de la inferencia en el worker hasta medir la primera. */
const expectedWorkerMs: Record<CutoutBackend, number> = { gpu: 1_500, cpu: DEFAULT_INFERENCE_MS };
let workerReady = false;
/** El worker no arranca o se ha caído en esta sesión: ya no se intenta. */
let workerBroken = false;

function debugSetting(): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem("bbs:cutout");
  } catch {
    return null;
  }
}

function shouldUseWorker(): boolean {
  return !workerBroken && debugSetting() !== "main" && cutoutWorkerSupported();
}

function workerForce(): CutoutForce {
  return debugSetting() === "cpu" ? "cpu" : undefined;
}

async function workerPreload(onProgress?: OnCutoutProgress): Promise<void> {
  if (workerReady) return;
  onProgress?.({ stage: "preparing", fraction: null });
  await initCutoutWorker(workerForce(), {
    onDownload: (fraction) => onProgress?.({ stage: "preparing", fraction }),
  });
  workerReady = true;
}

async function workerRemove(blob: Blob, onProgress?: OnCutoutProgress): Promise<Blob> {
  await workerPreload(onProgress);

  let fraction = 0;
  const report = (f: number) => {
    fraction = Math.max(fraction, f);
    onProgress?.({ stage: "cutting", fraction });
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  const stopTimer = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  report(0);
  try {
    const result = await cutInWorker(blob, workerForce(), {
      // Solo si la GPU falla a media foto y hay que bajar el modelo de CPU.
      onDownload: (f) => onProgress?.({ stage: "preparing", fraction: f }),
      onInferenceStart: (backend) => {
        stopTimer();
        const start = performance.now();
        const expected = expectedWorkerMs[backend];
        report(estimateCutFraction(0, expected));
        timer = setInterval(
          () => report(estimateCutFraction(performance.now() - start, expected)),
          TICK_MS,
        );
      },
      onInferenceEnd: (backend, ms) => {
        stopTimer();
        expectedWorkerMs[backend] = ms;
        report(0.95);
      },
    });
    report(1);
    return result.blob;
  } finally {
    stopTimer();
  }
}

/**
 * Decide qué hacer con un fallo del worker: lanza el ImagingError que toca o,
 * si vuelve sin lanzar, hay que seguir por el camino antiguo.
 */
function onWorkerFailure(err: unknown): void {
  const phase = err instanceof CutoutWorkerError ? err.phase : "crash";
  // Esta foto no se puede recortar (ya se intentó también en CPU).
  if (phase === "cut") throw new ImagingError("cut_failed", { cause: err });
  // Descarga del modelo colgada: esta vez falla y se puede reintentar; no se
  // deja de usar el worker por un fallo pasajero de red.
  if (phase === "load" && err instanceof Error && err.message === CUTOUT_STALLED) {
    workerReady = false;
    throw new ImagingError("model_load_failed", { cause: err });
  }
  // Sin red no se puede saber si el worker vale: que la cola espere (7.6).
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new ImagingError("model_load_failed", { cause: err });
  }
  console.warn("[cutout] el worker no está disponible; se recorta en el hilo principal", err);
  workerBroken = true;
  workerReady = false;
}

// ───────── API pública ─────────

/** Cancela el recorte en marcha en el worker (la foto se ha quitado de la cola). */
export function cancelCutout(): void {
  cancelCutoutWorker();
}

/** ¿Ya está descargado y listo el modelo en esta sesión? */
export function isCutoutReady(): boolean {
  return shouldUseWorker() ? workerReady : legacyReady;
}

/**
 * Carga el runtime y el modelo (idempotente). Avisa del progreso de descarga.
 * Lanza ImagingError("model_load_failed") si no se puede (p. ej. sin red).
 */
export async function preloadCutout(onProgress?: OnCutoutProgress): Promise<void> {
  if (shouldUseWorker()) {
    try {
      await workerPreload(onProgress);
      return;
    } catch (err) {
      onWorkerFailure(err);
    }
  }
  await legacyPreload(onProgress);
}

/**
 * Quita el fondo y devuelve un PNG con transparencia del mismo tamaño.
 * Llama a `onProgress` con "preparing" (solo si hay que cargar el modelo) y
 * después con "cutting" (0–1). Errores: model_load_failed, cut_failed.
 */
export async function removeBackground(blob: Blob, onProgress?: OnCutoutProgress): Promise<Blob> {
  if (shouldUseWorker()) {
    try {
      return await workerRemove(blob, onProgress);
    } catch (err) {
      onWorkerFailure(err);
    }
  }
  return legacyRemove(blob, onProgress);
}
