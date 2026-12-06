// Copia el runtime de onnxruntime-web a public/bg-removal/ort-<versión>/ para
// que el worker de recorte (public/bg-removal/worker.mjs) lo cargue desde
// nuestro propio origen, sin pasar por el empaquetador ni por una CDN.
// Se ejecuta solo antes de `dev` y de `build` (predev / prebuild). La carpeta
// de destino está en .gitignore: son ~37 MB que salen de node_modules.
import { copyFile, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "onnxruntime-web", "dist");
const publicDir = join(root, "public", "bg-removal");

// GPU: ort.webgpu + wasm "jsep". CPU: ort.wasm + wasm normal (la mitad de peso).
const FILES = [
  "ort.webgpu.min.mjs",
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
  "ort.wasm.min.mjs",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
];

const { version } = JSON.parse(
  await readFile(join(root, "node_modules", "onnxruntime-web", "package.json"), "utf8"),
);
const dirName = `ort-${version}`;

// El worker lleva la carpeta escrita a mano: si se sube la versión de
// onnxruntime-web sin tocarlo, el build falla aquí y no en el navegador.
const worker = await readFile(join(publicDir, "worker.mjs"), "utf8");
if (!worker.includes(`./${dirName}/`)) {
  console.error(
    `[copy-ort] public/bg-removal/worker.mjs no apunta a ./${dirName}/. ` +
      "Actualiza ORT_DIR en el worker a la versión instalada de onnxruntime-web.",
  );
  process.exit(1);
}

// Fuera las copias de versiones anteriores.
for (const entry of await readdir(publicDir)) {
  if (entry.startsWith("ort-") && entry !== dirName) {
    await rm(join(publicDir, entry), { recursive: true, force: true });
  }
}

const dest = join(publicDir, dirName);
await mkdir(dest, { recursive: true });
let copied = 0;
for (const file of FILES) {
  const from = join(src, file);
  const to = join(dest, file);
  const [a, b] = await Promise.all([stat(from), stat(to).catch(() => null)]);
  if (b && b.size === a.size && b.mtimeMs >= a.mtimeMs) continue;
  await copyFile(from, to);
  copied++;
}
console.log(`[copy-ort] public/bg-removal/${dirName}/ (${copied} de ${FILES.length} copiados)`);
