# Feature 001 — Probador virtual (vestir al usuario con IA)

> Estado: propuesta (idea futura, sin aprobar ni planificar)
> Fecha: 06-12-2026

## Contexto y motivación

Idea de John: que el usuario suba fotos de su cuerpo y que una IA lo "vista" con las prendas de su armario, para ver el outfit puesto y no solo como collage.

El 06-12-2026 se investigó con tres subagentes (mercado, técnica y coste, privacidad). **No se ha probado ningún modelo ni se ha tocado código.** Todo lo de calidad viene de fuentes o es suposición, y está marcado.

Requisito de John: **sin gastar nada.**

## Conclusión de la investigación

- **Se puede**, y hay una vía gratuita para probarlo y para pocos usuarios.
- **La calidad está sin demostrar.** Es la queja principal de todos los productos que ya lo hacen.
- **Tres cambios sobre la idea original:**
  1. Pedir la foto con **ropa base ajustada** (camiseta y mallas o shorts), no con poca ropa. Las fotos en ropa interior pueden disparar los filtros de las APIs y son más delicadas si se filtran. Nadie del mercado las pide.
  2. **Una foto de cuerpo entero**, no varias: todos los modelos vistos trabajan sobre una sola foto de persona.
  3. La foto del cuerpo **se queda en el dispositivo** (IndexedDB u OPFS), no en Supabase, y solo se envía al generar.

## Mercado: quién lo hace ya

| Producto | Qué pide | Prendas propias | Precio |
|---|---|---|---|
| Alta | Retrato y selfie de cuerpo entero opcional | Sí (según la prensa) | Gratis |
| Acloset | Una foto | Sí | Gratis hasta 100 prendas; 3,99–9,99 $/mes |
| Wardrowbe | Foto de cuerpo entero, pose neutra | Sí, una prenda por generación (10–30 s) | Premium, por créditos |
| Doji | Unas pocas fotos (en 2025: 6 selfies y 2 de cuerpo) | Parcial | Gratis |
| ChatGPT | Selfie o foto de cuerpo entero | Sí, de facto | Incluido |
| Google "Try it on" | Foto de cuerpo entero | No, solo catálogo | Gratis |
| Zara, Zalando, ASOS | Selfie y foto de cuerpo, o medidas | No, solo catálogo | Gratis |

- **Hueco real:** los grandes solo visten con su catálogo porque quieren vender. Con prendas propias lo hacen pocas apps.
- **Quejas repetidas:** avatares que no se parecen, prendas deformadas, pantalones y zapatos peor que tops y vestidos, lentitud. Ninguno predice la talla.
- **Dónde diferenciarse (opinión):** solo prendas propias, sin empujar a comprar, una sola foto, opción de no mostrar la cara, y el probador como extra del collage, no como sustituto. Competir en realismo con Alta o Google no es realista.
- **Sin confirmar:** qué plan incluye el probador en Acloset, si Whering lo tiene, y la disponibilidad en España. Varias comparativas son blogs de competidores.

Fuentes: [Alta en TechCrunch](https://techcrunch.com/?p=3092988) · [Acloset](https://www.acloset.app/) · [Wardrowbe](https://wardrowbe-landing.pages.dev/docs/try-on/virtual-try-on/) · [Doji](https://apps.apple.com/us/app/id6737292650) · [Google Try it on](https://techcrunch.com/2025/10/08/googles-virtual-try-on-shopping-tool-expands-to-more-countries-now-lets-you-try-on-shoes/) · [Zara](https://stellar.ie/?p=147042)

## Opciones técnicas, de mejor a peor

| # | Opción | Gratis | Pros | Contras |
|---|---|---|---|---|
| 1 | **FLUX.2 klein 4B en Cloudflare Workers AI** | Sí: 10.000 neurons/día; unas 50–65 imágenes/día para toda la app (cálculo estimado) | Outfit de hasta 3 prendas en una pasada; licencia Apache 2.0; retención cero; sin tarjeta | Cada prenda va a menos de 512 px (se pierden estampados y logos); cuota compartida; calidad para esto sin medir |
| 2 | **Space propio en Hugging Face ZeroGPU con FASHN VTON v1.5** | Sí: 2 min de GPU/día sin cuenta, 5 con cuenta, por visitante | Modelo especializado, mejor fidelidad de prenda; Apache 2.0 | Una prenda por pasada; sin calzado ni accesorios; colas |
| 3 | Space propio en ZeroGPU con Qwen-Image-Edit-2511 | Sí, misma cuota | Varias prendas y accesorios por instrucción | Modelo grande y lento; fidelidad no garantizada |
| 4 | Gemini de pago | No: ~0,034 $ por imagen | Probablemente la mejor calidad (suposición) | Cuesta dinero; filtro de imagen no configurable |
| 5 | APIs de try-on de pago (FASHN, Kling, fal) | No: 0,02–0,10 $ por imagen | Sencillas de integrar | Casi todas una sola prenda |
| 6 | Navegador con WebGPU | Sería gratis | Privacidad total | **No viable hoy:** los modelos piden ~13 GB de memoria gráfica |

- **Descartado:** Gemini ya no tiene capa gratuita de imagen, y sus condiciones exigen servicio de pago para apps con usuarios en el EEE. Replicate, fal y OpenAI no tienen capa gratuita permanente.
- **Modelos abiertos descartados por licencia no comercial:** CatVTON, IDM-VTON, OOTDiffusion, FitDiT, FLUX.2 klein 9B.
- **Sin confirmar:** la calidad real de klein 4B en try-on de varias prendas, si Cloudflare aplica filtro de contenido, si una foto en ropa interior dispara bloqueos, y si una cuenta gratuita de Hugging Face puede crear hoy un Space ZeroGPU.

Fuentes: [precios de Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [FLUX.2 klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) · [ZeroGPU](https://huggingface.co/docs/hub/spaces-zerogpu) · [FASHN VTON v1.5](https://github.com/fashn-AI/fashn-vton-1.5) · [comparativa de modelos abiertos (FASHN)](https://fashn.ai/blog/comparing-the-top-4-open-source-virtual-try-on-viton-models) · [precios de Gemini](https://aistudio.google.com/docs/pricing) · [APIs de pago (fal)](https://fal.ai/learn/tools/best-virtual-try-on-apis-2026)

## Limitaciones conocidas

- **Outfit completo:** los modelos fallan al vestir conjuntos enteros y capas ([benchmark Garments2Look](https://arxiv.org/abs/2603.14153)). Encadenar generaciones acumula errores.
- **Fidelidad de prenda:** no garantizada en los modelos generalistas.
- **Cara y cuerpo:** pueden cambiar, porque se regenera la imagen entera.
- **Calzado y accesorios:** los modelos especializados no los cubren.
- **Talla:** es una visualización, no una prueba de talla.

## Privacidad y riesgos

No es asesoramiento legal; viene de artículos de despachos, no del texto oficial.

- **Solo John con sus fotos:** prácticamente sin obligaciones.
- **Pocos invitados adultos:** asumible con consentimiento explícito, sin guardar la foto en servidor y con un proveedor que no entrene con las fotos ni las retenga. John es el responsable de esos datos.
- **Abrir al público:** antes harían falta control de edad (mayores de 18), filtros técnicos, canal de denuncia, contrato de encargado con el proveedor, evaluación de impacto, etiqueta de "generada con IA" (art. 50 del reglamento europeo de IA) y revisión por un abogado.

Riesgos graves a prevenir por diseño:
1. **Menores** que suban fotos.
2. **Fotos de otra persona** sin permiso (deepfakes).
3. **Fuga** de fotos del cuerpo.

Medidas vistas en productos reales: solo mayores de 18, declaración de "la persona de la foto soy yo", no admitir lencería ni baño como prenda, borrado en cualquier momento, no usar las fotos para entrenar.

Discrepancia entre informes: el de privacidad descarta los planes gratuitos; el técnico señala que Cloudflare declara retención cero también en su cuota gratuita. Hay que releer sus condiciones antes de usarlo con fotos de invitados.

Fuentes: [ayuda de Google Try-On](https://support.google.com/googleshopping/answer/16253678?hl=en) · [condiciones de Gemini](https://aistudio.google.com/docs/terms) · [AEPD: evaluación de impacto](https://www.aepd.es/preguntas-frecuentes/2-tus-obligaciones-como-responsable-del-tratamiento/10-evaluacion-de-impacto/FAQ-0226-en-que-supuestos-es-necesario-realizar-una-evaluacion-de-impacto) · [art. 50 del reglamento de IA](https://artificialintelligenceact.eu/it/transparency-rules-article-50/) · [retención de datos en FASHN](https://docs.fashn.ai/api-overview/data-retention-privacy)

## Alcance (si se aprueba)

1. **Fase 0 — prueba manual, sin código y sin coste.** Con 3–5 fotos de John y 6–8 prendas reales, probar a mano el Space público de FASHN VTON v1.5 y el playground de klein 4B en Cloudflare. Probar con ropa ajustada y con poca ropa para medir bloqueos. **Criterio de corte:** si la prenda no se reconoce o la cara cambia en más de un tercio de las pruebas, se descarta.
2. **Fase 1 — prototipo oculto, solo para John.** Ruta de API hacia klein 4B, una foto de cuerpo guardada en el dispositivo, outfit de hasta 3 prendas, contador de cuota diaria y aviso de consentimiento.
3. **Fase 2 — outfit completo.** Collage automático para calzado y accesorios, reintento y "guardar look".
4. **Fase 3 — alternativa de fidelidad.** Si klein pierde detalle, Space propio con FASHN VTON para arriba y abajo.
5. **Fase 4 — solo si lo gratis no convence.** Valorar Gemini de pago con tope de gasto (100 imágenes al mes serían unos 3,4 $).

## Fuera de alcance

- Fotos con poca ropa o en ropa interior.
- Predicción de talla.
- Vídeo, 3D o avatar animado.
- Abrirlo al público (requiere el trabajo legal de arriba).

## Impacto en la documentación existente

Ninguno todavía: es una propuesta. Si se aprueba, tocaría `spec.md` (nueva función y consentimiento), `architecture.md` (proveedor externo de IA y dónde se guarda la foto del cuerpo), `screens.md` y `open-questions.md`. `database.md` no cambiaría si la foto se queda en el dispositivo.

## Criterios de aceptación

Pendientes: se definen si la fase 0 sale bien.
