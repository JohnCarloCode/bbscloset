import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Idiomas sin enrutado: configuración por petición en src/i18n/request.ts.
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // `/` lleva al Vestidor con un 307 real (screens.md 1). El redirect() de
  // src/app/page.tsx queda de respaldo: dentro del <Suspense> raíz llega tarde
  // y solo puede hacer una redirección por meta refresh con estado 200.
  async redirects() {
    return [{ source: "/", destination: "/dresser", permanent: false }];
  },
  // Runtime de onnxruntime-web del worker de recorte (scripts/copy-ort.mjs):
  // la carpeta lleva la versión en el nombre, así que se puede cachear para
  // siempre. El worker.mjs se queda con la caché por defecto de public/.
  async headers() {
    return [
      {
        source: "/bg-removal/:ort(ort-[^/]+)/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
