// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/features/queue/db", () => ({
  loadItems: async () => [],
  saveItem: async () => {},
  deleteItem: async () => {},
}));
vi.mock("@/lib/imaging/shrink", () => ({ shrink: async (b: Blob) => b }));
vi.mock("@/lib/imaging/encode", () => ({
  toCutoutAndThumb: async (b: Blob) => ({
    cutout: { blob: b },
    thumb: { blob: b },
    width: 1,
    height: 1,
  }),
}));
// Recorte colgado que solo termina si se cancela (como el worker real).
const hang = vi.hoisted(() => ({ reject: null as null | ((e: unknown) => void) }));
vi.mock("@/lib/imaging/removeBackground", () => ({
  removeBackground: () =>
    new Promise<Blob>((_, reject) => {
      hang.reject = reject;
    }),
  cancelCutout: () => hang.reject?.(new Error("cancelled")),
}));

beforeAll(() => {
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal("window", {
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout,
    clearTimeout,
  });
  vi.stubGlobal("navigator", { onLine: true });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const tick = () => new Promise((r) => setTimeout(r, 20));

describe("runner: quitar una foto mientras se recorta (QA 13-12)", () => {
  it("cancela el recorte y la cola sigue con la siguiente", async () => {
    const { useQueueStore } = await import("./store");
    const { startRunner } = await import("./runner");
    const s = useQueueStore.getState();
    await s.init("u1");
    const a = await s.enqueue("garment", new Blob(["a"]), "cut");
    const b = await s.enqueue("garment", new Blob(["b"]), "as-is");
    const stop = startRunner();
    const status = (id: string) =>
      useQueueStore.getState().items.find((i) => i.localId === id)?.status;
    await tick();
    expect(status(a)).toBe("cutting");
    useQueueStore.getState().remove(a);
    await tick();
    await tick();
    expect(status(b)).toBe("ready");
    stop();
  });
});
