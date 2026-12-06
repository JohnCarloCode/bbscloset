// Worker de recorte de fondo (cliente: src/lib/imaging/cutoutWorker.ts).
// Es un archivo estático: no pasa por Turbopack y se puede cambiar sin tocar
// el bundle. Medidas y decisiones: pruebas/recorte/resultados-webgpu.md.
//
// Ojo al medirlo: en una pestaña en la que nadie ha hecho clic todavía, Chrome
// da a los workers prioridad de fondo y la CPU va ~6 veces más lenta (los
// "60 s por foto" del paso 3.14). Con un clic en la página vuelve a lo normal.
//
// - Runtime: onnxruntime-web, copiado a ./ort-<versión>/ por scripts/copy-ort.mjs.
// - Modelo: ISNet en fp16 (88 MB), el mismo para GPU y CPU. El cuantizado de
//   44 MB que usaba la app deja motas alrededor de la prenda y en CPU tarda lo
//   mismo, así que ya no se usa aquí.
// - Con WebGPU va en la GPU. Sin WebGPU, o si la GPU falla o devuelve una
//   máscara inválida: wasm en CPU, un solo hilo.
// - El modelo se baja de la CDN de img.ly (la misma de antes) y se guarda en
//   Cache Storage junto con el wasm.
//
// Mensajes que recibe: { type: "init", id, force? } y { type: "cut", id, blob }.
// Mensajes que envía:  progress, ready, inference-start, inference-end, done, error.

const ORT_DIR = new URL("./ort-1.21.0/", import.meta.url).href;
const MODEL_BASE = "https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/";
const MODEL_KEY = "/models/isnet_fp16";
const WASM_FILE = {
  gpu: "ort-wasm-simd-threaded.jsep.wasm",
  cpu: "ort-wasm-simd-threaded.wasm",
};
// Solo para repartir la barra de descarga antes de conocer los tamaños reales.
const WASM_BYTES = { gpu: 23_900_000, cpu: 12_700_000 };
const CACHE_NAME = "bbs-cutout-v1";
/** Lado de la entrada del modelo (ISNet: 1024 × 1024, sin respetar proporción). */
const SIZE = 1024;

let ort = null;
/** Qué runtime está cargado: "gpu" (ort.webgpu, vale también para wasm) o "cpu". */
let runtime = null;
let session = null;
/** Con qué corre la sesión actual: "gpu" o "cpu". */
let backend = null;
let initPromise = null;

function post(msg, transfer) {
  self.postMessage(msg, transfer ?? []);
}

async function openCache() {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null; // modo privado o sin Cache Storage: se tira de la caché HTTP
  }
}

/** Descarga (o saca de Cache Storage) y avisa de los bytes según llegan. */
async function fetchBytes(url, onBytes) {
  const cache = await openCache();
  let response = cache ? await cache.match(url).catch(() => undefined) : undefined;
  if (!response) {
    response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} en ${url}`);
    if (cache) {
      // Sin esperar: si no cabe (cuota), la próxima vez se vuelve a bajar.
      cache.put(url, response.clone()).catch(() => {});
    }
  }
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    onBytes?.(buf.byteLength);
    return buf;
  }
  const reader = response.body.getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    total += value.byteLength;
    onBytes?.(value.byteLength);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

let resourcesPromise = null;
function resources() {
  resourcesPromise ??= fetchBytes(MODEL_BASE + "resources.json")
    .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)))
    .catch((err) => {
      resourcesPromise = null;
      throw err;
    });
  return resourcesPromise;
}

/** El modelo viene troceado (4 MB por trozo) con un índice en resources.json. */
async function fetchModel(key, onTotal, onBytes) {
  const entry = (await resources())[key];
  if (!entry) throw new Error(`Modelo ${key} no encontrado en resources.json`);
  onTotal(entry.size);
  const out = new Uint8Array(entry.size);
  // De 4 en 4: sin límite, 22 descargas a la vez se pisan entre sí en móvil.
  const queue = [...entry.chunks];
  const next = async () => {
    for (let chunk = queue.shift(); chunk; chunk = queue.shift()) {
      const bytes = await fetchBytes(MODEL_BASE + chunk.name, onBytes);
      const [from, to] = chunk.offsets;
      if (bytes.byteLength !== to - from) throw new Error(`Trozo ${chunk.name} incompleto`);
      out.set(bytes, from);
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  return out;
}

async function hasWebGpu() {
  try {
    return Boolean(await self.navigator.gpu?.requestAdapter());
  } catch {
    return false;
  }
}

/** Carga runtime + modelo para `target` y crea la sesión. Avisa del progreso de descarga. */
async function createSession(target, id) {
  let total = runtime ? 0 : WASM_BYTES[target];
  let loaded = 0;
  const report = () =>
    post({ type: "progress", id, fraction: total > 0 ? Math.min(1, loaded / total) : null });
  const onBytes = (n) => {
    loaded += n;
    report();
  };

  // No se guarda en memoria (88 MB): si hay que rehacer la sesión en CPU,
  // vuelve a salir de Cache Storage.
  const modelPromise = fetchModel(
    MODEL_KEY,
    (size) => {
      total += size;
      report();
    },
    onBytes,
  );

  if (!runtime) {
    const file = target === "gpu" ? "ort.webgpu.min.mjs" : "ort.wasm.min.mjs";
    const [mod, wasm] = await Promise.all([
      import(ORT_DIR + file),
      fetchBytes(ORT_DIR + WASM_FILE[target], onBytes),
      // Si el modelo falla mientras tanto, que no quede una promesa rechazada suelta.
      modelPromise.catch(() => {}),
    ]);
    ort = mod.default ?? mod;
    // Sin COOP/COEP no hay SharedArrayBuffer: un hilo. Con aislamiento, hasta 4.
    ort.env.wasm.numThreads = self.crossOriginIsolated
      ? Math.min(4, self.navigator.hardwareConcurrency || 1)
      : 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = ORT_DIR;
    ort.env.wasm.wasmBinary = wasm.buffer;
    runtime = target;
  }

  const model = await modelPromise;
  session = await ort.InferenceSession.create(model, {
    executionProviders: [target === "gpu" ? "webgpu" : "wasm"],
    graphOptimizationLevel: "all",
  });
  backend = target;
}

async function init(id, force) {
  const wantGpu = force !== "cpu" && (await hasWebGpu());
  if (wantGpu) {
    try {
      await createSession("gpu", id);
      return;
    } catch (err) {
      console.warn("[cutout worker] WebGPU no disponible, se usa la CPU", err);
      session = null;
    }
  }
  await createSession("cpu", id);
}

function ensureInit(id, force) {
  initPromise ??= init(id, force).catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

/** Píxeles RGBA 1024×1024 → tensor float32 [1, 3, 1024, 1024], como hace img.ly. */
function toInput(rgba) {
  const plane = SIZE * SIZE;
  const data = new Float32Array(3 * plane);
  for (let i = 0, j = 0; j < plane; i += 4, j++) {
    data[j] = (rgba[i] - 128) / 256;
    data[j + plane] = (rgba[i + 1] - 128) / 256;
    data[j + 2 * plane] = (rgba[i + 2] - 128) / 256;
  }
  return new ort.Tensor("float32", data, [1, 3, SIZE, SIZE]);
}

/** Ejecuta el modelo. Devuelve la máscara (0–1) o null si no es válida. */
async function infer(input) {
  const outputs = await session.run({ [session.inputNames[0]]: input });
  const mask = outputs[session.outputNames[0]].data;
  let max = 0;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i];
    if (v !== v) return null; // NaN
    if (v > max) max = v;
  }
  // Una GPU que no calcula bien en fp16 suele devolver todo ceros.
  return max < 0.01 ? null : mask;
}

async function cut(id, blob) {
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;

  const full = new OffscreenCanvas(width, height);
  const fullCtx = full.getContext("2d", { willReadFrequently: true });
  fullCtx.drawImage(bitmap, 0, 0);
  const image = fullCtx.getImageData(0, 0, width, height);

  const small = new OffscreenCanvas(SIZE, SIZE);
  const smallCtx = small.getContext("2d", { willReadFrequently: true });
  smallCtx.drawImage(bitmap, 0, 0, SIZE, SIZE);
  bitmap.close();
  const input = toInput(smallCtx.getImageData(0, 0, SIZE, SIZE).data);

  post({ type: "inference-start", id, backend });
  const start = performance.now();
  let mask = null;
  let failure = null;
  try {
    mask = await infer(input);
  } catch (err) {
    failure = err;
  }
  if (!mask && backend === "gpu") {
    // La GPU ha fallado (o ha devuelto basura): se repite en CPU y la sesión
    // se queda en CPU para las fotos siguientes.
    console.warn("[cutout worker] fallo en WebGPU, se repite en CPU", failure);
    await session.release?.().catch(() => {});
    session = null;
    await createSession("cpu", id);
    post({ type: "inference-start", id, backend });
    failure = null;
    mask = await infer(input);
  }
  if (failure) throw failure;
  const ms = performance.now() - start;
  post({ type: "inference-end", id, backend, ms });

  // Máscara 1024×1024 → tamaño original (bilineal, lo hace el canvas).
  const maskPixels = new ImageData(SIZE, SIZE);
  const plane = SIZE * SIZE;
  for (let i = 0, j = 0; j < plane; i += 4, j++) {
    // Sin máscara válida ni en CPU (imagen vacía): todo transparente.
    const v = mask ? Math.max(0, Math.min(255, Math.round(mask[j] * 255))) : 0;
    maskPixels.data[i] = v;
    maskPixels.data[i + 1] = v;
    maskPixels.data[i + 2] = v;
    maskPixels.data[i + 3] = 255;
  }
  smallCtx.putImageData(maskPixels, 0, 0);
  const scaled = new OffscreenCanvas(width, height);
  const scaledCtx = scaled.getContext("2d", { willReadFrequently: true });
  scaledCtx.drawImage(small, 0, 0, width, height);
  const alpha = scaledCtx.getImageData(0, 0, width, height).data;

  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    px[i + 3] = Math.round((px[i + 3] * alpha[i]) / 255);
  }
  fullCtx.putImageData(image, 0, 0);
  const out = await full.convertToBlob({ type: "image/png" });
  post({ type: "done", id, blob: out, backend, ms });
}

// De uno en uno: el cliente ya serializa, pero aquí se garantiza.
let chain = Promise.resolve();

self.onmessage = (event) => {
  const msg = event.data;
  chain = chain.then(async () => {
    let phase = "load";
    try {
      await ensureInit(msg.id, msg.force);
      if (msg.type === "init") {
        post({ type: "ready", id: msg.id, backend });
        return;
      }
      phase = "cut";
      await cut(msg.id, msg.blob);
    } catch (err) {
      post({ type: "error", id: msg.id, phase, message: String(err?.message ?? err) });
    }
  });
};
