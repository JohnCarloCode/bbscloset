# Recorte en un worker estático con WebGPU y caída a CPU

Fecha: 06-12-2026. Equipo: MacBook con Apple M1 (8 núcleos), Chrome 158 de escritorio, con
corriente. Fotos: las 12 de `pruebas-fotos/streetwear/` (PNG 1024×1024). Modelo y runtime ya
descargados (no se mide la primera descarga). Sustituye a la decisión de
[resultados-3.14.md](resultados-3.14.md).

## Decisión

**Worker: sí.** El recorte sale del hilo principal y, donde hay WebGPU, va en la GPU.

- **Worker estático** `public/bg-removal/worker.mjs`, servido tal cual (no lo empaqueta
  Turbopack). El cliente es `src/lib/imaging/cutoutWorker.ts` y la interfaz de
  `removeBackground.ts` no cambia: la cola, el formulario y el lote siguen igual.
- **Runtime:** onnxruntime-web 1.21.0 (MIT), servido desde nuestro origen. `scripts/copy-ort.mjs`
  lo copia de `node_modules` a `public/bg-removal/ort-1.21.0/` antes de `dev` y de `build`
  (`predev` / `prebuild`); la carpeta está en `.gitignore`. Se sirve con caché de un año
  (`next.config.ts`).
- **Modelo:** ISNet (general use) en **fp16, 88 MB**, el mismo en GPU y en CPU. Sale de la CDN de
  img.ly (`staticimgly.com/@imgly/background-removal-data/1.7.0`), la misma que ya usaba la app,
  en 22 trozos de 4 MB, y se guarda en Cache Storage (`bbs-cutout-v1`) junto con el wasm.
- **Con WebGPU:** sesión en la GPU. **Sin WebGPU, o si la GPU falla o devuelve una máscara
  inválida** (NaN o todo ceros): wasm en CPU dentro del mismo worker, un solo hilo.
- **Último recurso:** si el navegador no admite el worker, no arranca o se cae, se recorta como
  antes, con `@imgly/background-removal` en el hilo principal (modelo cuantizado, bloquea).
- Para probar: `localStorage["bbs:cutout"] = "cpu"` fuerza la CPU en el worker y `"main"` fuerza
  el camino antiguo. Sin valor, elige solo.

## Tiempos por foto

Recorte completo de una foto (decodificar, inferir, aplicar la máscara y codificar el PNG), con
el modelo ya cargado. Medido con la `removeBackground` real de la app en una página temporal.

| Camino | `next dev` (3100) | Producción: `next build` + `next start` (3101) |
|---|---|---|
| **Worker + WebGPU** | 0,72 · 0,61 · 0,60 · 0,59 s | 12 fotos: 0,56–0,65 s (7 s en total) |
| **Worker + CPU** (forzada) | 8,7 · 8,6 · 9,1 s | 8,8 · 8,7 · 8,6 s |
| **Hilo principal** (img.ly, lo que había) | 8,8 · 8,7 s | 8,7 · 8,7 · 8,5 s |

- La primera foto en GPU tarda algo más (0,65–1,0 s): compila los shaders.
- Cargar runtime y modelo desde la caché hasta poder recortar: 0,4–1,9 s.
- La caída de GPU a CPU a media foto se probó forzando el fallo: 9,0 s esa foto y 8,5 s la
  siguiente, con el mismo resultado que la CPU directa.

## Bloqueo del hilo principal (producción)

`PerformanceObserver('longtask')` y un `setInterval` de 100 ms que guarda el mayor retraso entre
ticks, igual que en el paso 3.14.

| Camino | Long tasks | Mayor retraso entre ticks | Valores de progreso distintos por foto |
|---|---|---|---|
| Worker + WebGPU | 0 | 6 ms (13 ms sin clic previo) | 5–6 (dura medio segundo) |
| Worker + CPU | 0 | 1–2 ms | 37–38 |
| Hilo principal (img.ly) | 1 por foto, de 8,5–8,7 s | 8,6 s | 4 |

## Calidad

- Con el modelo **cuantizado** (`isnet_quint8`, el que usaba la app) varias de estas fotos salen
  con **motas blancas semitransparentes alrededor de la prenda** (la primera y la tercera, por
  ejemplo). Pasa igual en el hilo principal con img.ly y en el worker: es del modelo.
- Con **fp16**, en GPU y en CPU, las 12 fotos salen limpias, sin motas. GPU y CPU dan
  prácticamente el mismo archivo (405 297 y 404 876 bytes en la primera foto; el cuantizado,
  788 189).
- Por eso el worker usa fp16 también en CPU: tarda lo mismo que el cuantizado (8,7 s frente a
  8,5 s) y recorta mejor. A cambio, la primera descarga pasa de 44 MB a 88 MB.
- Comparación a ojo sobre fondo verde. No se ha probado con prendas claras sobre fondo claro.

## La causa de los «60 s por foto» del paso 3.14

No era Turbopack ni Next. Se reproduce con una página estática sin Next:

- En una pestaña en la que **nadie ha hecho clic todavía**, Chrome ejecuta los workers con
  prioridad de fondo: `ps -M` muestra el hilo del worker con prioridad 4 (el hilo principal, 47)
  y macOS lo deja en los núcleos de eficiencia. Un bucle de JavaScript puro tarda 2,0 s en el
  worker y 0,31 s en el hilo principal.
- Tras **un clic** en la página, el mismo bucle tarda 0,31 s en el worker, y sigue así.
- Con el recorte en CPU dentro del worker, en producción: **49,5 s** la foto sin clic previo y
  **8,4–8,5 s** las cinco siguientes después de un clic, sin recargar ni cambiar de worker.
- En el paso 3.14, las pruebas en `next dev` se hicieron en una pestaña con la que se había
  interactuado y las de producción en una recién abierta por la automatización. Esto último es
  una suposición: encaja con los números, pero no quedó anotado.
- En GPU apenas se nota: 0,68–0,97 s por foto sin clic frente a 0,56–0,65 s con clic.

Consecuencia para la app: quien sube una foto ya ha tocado la página, así que va a velocidad
normal. El único caso lento es la cola que **se reanuda sola al recargar** en un equipo sin
WebGPU: irá despacio hasta el primer clic o toque.

## Memoria (aproximada)

RSS del proceso de la pestaña, tomado con `ps` cada segundo durante dos inferencias en CPU dentro
del worker: pico de ~1,0 GB tanto con fp16 como con el cuantizado. Es una medida gruesa (el
proceso arrastraba memoria de pruebas anteriores). No se ha medido el pico en GPU.

## Sin medir

- **Móvil real** (Android e iPhone): tiempos, si hay WebGPU, memoria y estabilidad. Nada de este
  documento vale para el móvil.
- **Primera descarga** en frío: 88 MB de modelo + 24 MB de wasm (con WebGPU) o 13 MB (sin ella).
  El tamaño real por la red (con la compresión de Vercel) no se ha medido.
- Safari y Firefox. El worker necesita workers de módulo y `OffscreenCanvas`; si faltan, se usa
  el camino antiguo.
- Desplegado en Vercel: cabeceras de caché y que el proxy no intercepte `/bg-removal/`.
- 20–30 fotos seguidas y la cola real de la app con sesión iniciada (se midió con una página
  temporal que llama a `removeBackground`, ya borrada).

## Licencias

- onnxruntime-web: MIT.
- ISNet (pesos originales del proyecto DIS): Apache-2.0 según su repositorio (dato de memoria,
  sin comprobar hoy). El archivo fp16 que se descarga es la
  conversión que publica img.ly en `@imgly/background-removal-data`, cuyo paquete es AGPL-3.0,
  igual que `@imgly/background-removal`, que la app ya usa y que sigue como último recurso. Si
  algún día hay que salir de la AGPL, hay que quitar img.ly y servir una conversión propia del
  ISNet original.
- Descartados: RMBG-1.4 (licencia no comercial), BiRefNet-lite (MIT, pero 115 MB en fp16 y sin
  probar) y MODNet (solo retratos).
