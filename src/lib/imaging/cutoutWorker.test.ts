import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Worker falso: guarda lo que recibe y deja que el test conteste a mano.
class FakeWorker {
  static instances: FakeWorker[] = [];
  static failOnCreate = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault?: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  sent: Array<Record<string, unknown>> = [];
  terminated = false;

  constructor(
    readonly url: string,
    readonly options?: { type?: string },
  ) {
    if (FakeWorker.failOnCreate) throw new Error("no module workers");
    FakeWorker.instances.push(this);
  }
  postMessage(msg: Record<string, unknown>) {
    this.sent.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: Record<string, unknown>) {
    this.onmessage?.({ data });
  }
}

const imgly = vi.hoisted(() => ({
  preload: vi.fn(async () => {}),
  removeBackground: vi.fn(async () => new Blob(["legacy"], { type: "image/png" })),
}));
vi.mock("@imgly/background-removal", () => imgly);

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const lastWorker = () => FakeWorker.instances[FakeWorker.instances.length - 1];

async function load() {
  vi.resetModules();
  const worker = await import("./cutoutWorker");
  const api = await import("./removeBackground");
  const errors = await import("./errors");
  return { worker, api, errors };
}

beforeEach(() => {
  FakeWorker.instances = [];
  FakeWorker.failOnCreate = false;
  imgly.preload.mockClear();
  imgly.removeBackground.mockClear();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("navigator", { onLine: true });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("recorte en el worker", () => {
  it("usa el worker estático como módulo y devuelve su PNG", async () => {
    const { api } = await load();
    const progress: string[] = [];
    const promise = api.removeBackground(new Blob(["x"]), (p) =>
      progress.push(`${p.stage}:${p.fraction}`),
    );
    await flush();

    const w = lastWorker();
    expect(w.url).toBe("/bg-removal/worker.mjs");
    expect(w.options).toEqual({ type: "module" });
    expect(w.sent[0]).toMatchObject({ type: "init", id: 1 });
    w.reply({ type: "progress", id: 1, fraction: 0.5 });
    w.reply({ type: "ready", id: 1, backend: "gpu" });
    await flush();

    expect(w.sent[1]).toMatchObject({ type: "cut", id: 2 });
    w.reply({ type: "inference-start", id: 2, backend: "gpu" });
    w.reply({ type: "inference-end", id: 2, backend: "gpu", ms: 500 });
    const png = new Blob(["png"], { type: "image/png" });
    w.reply({ type: "done", id: 2, blob: png, backend: "gpu", ms: 500 });

    await expect(promise).resolves.toBe(png);
    expect(api.isCutoutReady()).toBe(true);
    expect(imgly.removeBackground).not.toHaveBeenCalled();
    expect(progress[0]).toBe("preparing:null");
    expect(progress).toContain("preparing:0.5");
    expect(progress).toContain("cutting:0.95");
    expect(progress[progress.length - 1]).toBe("cutting:1");
  });

  it("no vuelve a cargar el modelo en la segunda foto", async () => {
    const { api } = await load();
    const first = api.removeBackground(new Blob(["a"]));
    await flush();
    const w = lastWorker();
    w.reply({ type: "ready", id: 1, backend: "cpu" });
    await flush();
    w.reply({ type: "done", id: 2, blob: new Blob(["1"]), backend: "cpu", ms: 9000 });
    await first;

    const second = api.removeBackground(new Blob(["b"]));
    await flush();
    expect(w.sent.map((m) => m.type)).toEqual(["init", "cut", "cut"]);
    w.reply({ type: "done", id: 3, blob: new Blob(["2"]), backend: "cpu", ms: 9000 });
    await second;
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it("un fallo al recortar la foto es cut_failed y no abandona el worker", async () => {
    const { api, errors } = await load();
    const promise = api.removeBackground(new Blob(["x"]));
    await flush();
    const w = lastWorker();
    w.reply({ type: "ready", id: 1, backend: "gpu" });
    await flush();
    w.reply({ type: "error", id: 2, phase: "cut", message: "decode" });

    const err = await promise.catch((e: unknown) => e);
    expect(errors.isImagingError(err) && err.code).toBe("cut_failed");
    expect(imgly.removeBackground).not.toHaveBeenCalled();
    expect(api.isCutoutReady()).toBe(true);
  });
});

describe("último recurso: hilo principal", () => {
  it("si el worker no carga, recorta con img.ly y deja de usar el worker", async () => {
    const { api } = await load();
    const promise = api.removeBackground(new Blob(["x"]));
    await flush();
    lastWorker().reply({ type: "error", id: 1, phase: "load", message: "wasm" });

    const out = await promise;
    expect(await out.text()).toBe("legacy");
    expect(imgly.preload).toHaveBeenCalledTimes(1);

    await api.removeBackground(new Blob(["y"]));
    expect(FakeWorker.instances).toHaveLength(1);
    expect(imgly.removeBackground).toHaveBeenCalledTimes(2);
  });

  it("si el worker se cae a media foto, esa foto se repite en el hilo principal", async () => {
    const { api } = await load();
    const promise = api.removeBackground(new Blob(["x"]));
    await flush();
    const w = lastWorker();
    w.reply({ type: "ready", id: 1, backend: "gpu" });
    await flush();
    w.onerror?.({ message: "out of memory" });

    expect(await (await promise).text()).toBe("legacy");
    expect(w.terminated).toBe(true);
  });

  it("sin soporte de workers va directo a img.ly", async () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    const { api } = await load();
    expect(await (await api.removeBackground(new Blob(["x"]))).text()).toBe("legacy");
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("si el navegador no crea el worker, va a img.ly", async () => {
    FakeWorker.failOnCreate = true;
    const { api } = await load();
    expect(await (await api.removeBackground(new Blob(["x"]))).text()).toBe("legacy");
  });

  it("sin red no se descarta el worker: model_load_failed para que la cola espere", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const { api, errors } = await load();
    const promise = api.removeBackground(new Blob(["x"]));
    await flush();
    lastWorker().reply({ type: "error", id: 1, phase: "load", message: "Failed to fetch" });

    const err = await promise.catch((e: unknown) => e);
    expect(errors.isImagingError(err) && err.code).toBe("model_load_failed");
    expect(imgly.preload).not.toHaveBeenCalled();

    // Con red otra vez, se vuelve a intentar en el worker.
    vi.stubGlobal("navigator", { onLine: true });
    const retry = api.preloadCutout();
    await flush();
    lastWorker().reply({ type: "ready", id: 2, backend: "cpu" });
    await retry;
    expect(api.isCutoutReady()).toBe(true);
  });
});

describe("carga colgada y cancelación (QA 13-12)", () => {
  it("sin progreso durante la carga falla como model_load_failed y el worker se sigue usando", async () => {
    vi.useFakeTimers();
    try {
      const { api, errors } = await load();
      const promise = api.removeBackground(new Blob(["x"]));
      const caught = promise.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10);
      const first = lastWorker();
      expect(first.sent[0]).toMatchObject({ type: "init" });
      await vi.advanceTimersByTimeAsync(3 * 60_000 + 10);
      const err = await caught;
      expect(errors.isImagingError(err) && err.code).toBe("model_load_failed");
      expect(first.terminated).toBe(true);
      expect(imgly.removeBackground).not.toHaveBeenCalled();
      // Reintento: vuelve al worker (uno nuevo), no al hilo principal.
      const again = api.removeBackground(new Blob(["y"]));
      await vi.advanceTimersByTimeAsync(10);
      expect(FakeWorker.instances).toHaveLength(2);
      const w = lastWorker();
      w.reply({ type: "ready", id: 2, backend: "gpu" });
      await vi.advanceTimersByTimeAsync(10);
      w.reply({ type: "done", id: 3, blob: new Blob(["png"]), backend: "gpu", ms: 5 });
      expect(await (await again).text()).toBe("png");
    } finally {
      vi.useRealTimers();
    }
  });

  it("el progreso de descarga reinicia el reloj de la carga colgada", async () => {
    vi.useFakeTimers();
    try {
      const { api } = await load();
      const promise = api.removeBackground(new Blob(["x"]));
      await vi.advanceTimersByTimeAsync(10);
      const w = lastWorker();
      for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(2 * 60_000);
        w.reply({ type: "progress", id: 1, fraction: i / 4 });
      }
      expect(w.terminated).toBe(false);
      w.reply({ type: "ready", id: 1, backend: "gpu" });
      await vi.advanceTimersByTimeAsync(10);
      w.reply({ type: "done", id: 2, blob: new Blob(["png"]), backend: "gpu", ms: 5 });
      expect(await (await promise).text()).toBe("png");
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancelCutout termina el recorte en marcha como cut_failed", async () => {
    const { api, errors } = await load();
    const promise = api.removeBackground(new Blob(["x"]));
    const caught = promise.catch((e: unknown) => e);
    await flush();
    const w = lastWorker();
    w.reply({ type: "ready", id: 1, backend: "gpu" });
    await flush();
    api.cancelCutout();
    const err = await caught;
    expect(errors.isImagingError(err) && err.code).toBe("cut_failed");
    expect(w.terminated).toBe(true);
  });
});
