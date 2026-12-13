// Cliente del worker de recorte (public/bg-removal/worker.mjs).
// El worker es un archivo estático: no lo empaqueta Turbopack (de ahí el
// comentario `turbopackIgnore`), carga onnxruntime-web desde nuestro origen y
// usa WebGPU si la hay, con caída a CPU dentro del mismo worker.
// Este módulo solo habla con él: una petición cada vez, en orden de llegada.

export type CutoutBackend = "gpu" | "cpu";

/** Mensajes del worker (ver la cabecera de worker.mjs). */
type WorkerMessage =
  | { type: "progress"; id: number; fraction: number | null }
  | { type: "ready"; id: number; backend: CutoutBackend }
  | { type: "inference-start"; id: number; backend: CutoutBackend }
  | { type: "inference-end"; id: number; backend: CutoutBackend; ms: number }
  | { type: "done"; id: number; blob: Blob; backend: CutoutBackend; ms: number }
  | { type: "error"; id: number; phase: "load" | "cut"; message: string };

export type CutoutWorkerEvents = {
  /** Descarga del runtime y del modelo (0–1, o null si aún no se sabe el total). */
  onDownload?: (fraction: number | null) => void;
  /** Empieza la inferencia (puede repetirse si la GPU falla y se pasa a CPU). */
  onInferenceStart?: (backend: CutoutBackend) => void;
  onInferenceEnd?: (backend: CutoutBackend, ms: number) => void;
};

/**
 * Fallo del worker.
 * - "load": no se ha podido cargar el runtime o el modelo.
 * - "cut": el recorte de esta foto ha fallado (también en CPU).
 * - "crash": el worker no arranca o se ha caído; hay que dejar de usarlo.
 */
export class CutoutWorkerError extends Error {
  readonly phase: "load" | "cut" | "crash";

  constructor(phase: "load" | "cut" | "crash", message: string) {
    super(message);
    this.name = "CutoutWorkerError";
    this.phase = phase;
  }
}

export const CUTOUT_WORKER_URL = "/bg-removal/worker.mjs";

/** Para pruebas: `localStorage["bbs:cutout"] = "cpu"` fuerza la CPU dentro del worker. */
export type CutoutForce = "cpu" | undefined;

/** ¿Puede este navegador usar el worker? (worker de módulo + canvas fuera de pantalla). */
export function cutoutWorkerSupported(): boolean {
  return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";
}

type Pending = {
  events: CutoutWorkerEvents;
  resolve: (msg: WorkerMessage) => void;
  reject: (err: CutoutWorkerError) => void;
};

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, Pending>();
// Una petición cada vez: el worker ya lo garantiza, pero así los eventos de
// progreso de una foto nunca se mezclan con los de otra.
let chain: Promise<unknown> = Promise.resolve();

function crash(message: string, phase: CutoutWorkerError["phase"] = "crash") {
  worker?.terminate();
  worker = null;
  const err = new CutoutWorkerError(phase, message);
  for (const p of pending.values()) p.reject(err);
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  let created: Worker;
  try {
    created = new Worker(/* turbopackIgnore: true */ CUTOUT_WORKER_URL, { type: "module" });
  } catch (cause) {
    throw new CutoutWorkerError("crash", String(cause));
  }
  created.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const msg = event.data;
    const p = pending.get(msg.id);
    if (!p) return;
    switch (msg.type) {
      case "progress":
        p.events.onDownload?.(msg.fraction);
        return;
      case "inference-start":
        p.events.onInferenceStart?.(msg.backend);
        return;
      case "inference-end":
        p.events.onInferenceEnd?.(msg.backend, msg.ms);
        return;
      case "error":
        pending.delete(msg.id);
        p.reject(new CutoutWorkerError(msg.phase, msg.message));
        return;
      default:
        pending.delete(msg.id);
        p.resolve(msg);
    }
  };
  // Error al cargar el script (404, navegador sin workers de módulo…) o
  // excepción sin capturar dentro del worker.
  created.onerror = (event) => {
    event.preventDefault?.();
    crash(event.message || "worker error");
  };
  created.onmessageerror = () => crash("worker message error");
  worker = created;
  return created;
}

/**
 * Tope de un recorte ya con el modelo cargado. Si el worker se queda colgado,
 * se da por caído para que la cola no se pare (en CPU, un móvil lento puede
 * tardar más de un minuto por foto: el margen es amplio a propósito).
 */
const CUT_TIMEOUT_MS = 5 * 60_000;

/**
 * Antes de inferir (descarga del runtime y del modelo, arranque): si pasa
 * este tiempo sin ningún aviso de progreso, la carga se da por colgada (red
 * móvil que no responde, worker muerto sin onerror) y falla como "load", para
 * que la cola no se quede en "Preparando…" para siempre (QA 13-12).
 */
// Amplio: crear la sesión del modelo en un móvil lento no avisa de progreso.
const STALL_TIMEOUT_MS = 3 * 60_000;
/** Mensaje del fallo por carga colgada (removeBackground lo trata como pasajero). */
export const CUTOUT_STALLED = "cutout worker stalled";

/**
 * Cancela el recorte en marcha (la foto se ha quitado de la cola): se
 * termina el worker para no esperar a que acabe. Falla como "cut"; el
 * siguiente recorte arranca un worker nuevo.
 */
export function cancelCutoutWorker(): void {
  if (pending.size > 0) crash("cutout cancelled", "cut");
}

function request(
  message: { type: "init"; force?: CutoutForce } | { type: "cut"; blob: Blob; force?: CutoutForce },
  events: CutoutWorkerEvents,
): Promise<WorkerMessage> {
  const run = () =>
    new Promise<WorkerMessage>((resolve, reject) => {
      let w: Worker;
      try {
        w = getWorker();
      } catch (err) {
        reject(err as CutoutWorkerError);
        return;
      }
      const id = ++nextId;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
      };
      const watchStall = () => {
        stop();
        timer = setTimeout(() => crash(CUTOUT_STALLED, "load"), STALL_TIMEOUT_MS);
      };
      watchStall();
      pending.set(id, {
        events: {
          ...events,
          onDownload: (fraction) => {
            watchStall();
            events.onDownload?.(fraction);
          },
          // El reloj cuenta desde que empieza a inferir, no durante la descarga.
          onInferenceStart: (backend) => {
            stop();
            timer = setTimeout(() => crash("cutout worker timeout"), CUT_TIMEOUT_MS);
            events.onInferenceStart?.(backend);
          },
        },
        resolve: (msg) => {
          stop();
          resolve(msg);
        },
        reject: (err) => {
          stop();
          reject(err);
        },
      });
      w.postMessage({ ...message, id });
    });
  const result = chain.then(run, run);
  chain = result.catch(() => {});
  return result;
}

/** Carga runtime y modelo (idempotente en el worker). Devuelve con qué va a recortar. */
export async function initCutoutWorker(
  force: CutoutForce,
  events: CutoutWorkerEvents = {},
): Promise<CutoutBackend> {
  const msg = await request({ type: "init", force }, events);
  if (msg.type !== "ready") throw new CutoutWorkerError("crash", `unexpected ${msg.type}`);
  return msg.backend;
}

/** Recorta una foto en el worker. Devuelve un PNG con transparencia del mismo tamaño. */
export async function cutInWorker(
  blob: Blob,
  force: CutoutForce,
  events: CutoutWorkerEvents = {},
): Promise<{ blob: Blob; backend: CutoutBackend; ms: number }> {
  const msg = await request({ type: "cut", blob, force }, events);
  if (msg.type !== "done") throw new CutoutWorkerError("crash", `unexpected ${msg.type}`);
  return { blob: msg.blob, backend: msg.backend, ms: msg.ms };
}

/** Solo para tests: olvida el worker actual. */
export function resetCutoutWorkerForTests() {
  worker?.terminate();
  worker = null;
  pending.clear();
  chain = Promise.resolve();
  nextId = 0;
}
