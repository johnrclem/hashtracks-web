import { readCapped } from "./read-capped";

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("readCapped", () => {
  it("reads a body up to and including the cap", async () => {
    const { bytes, truncated } = await readCapped(new Response("hello"), 5);
    expect([text(bytes), truncated]).toEqual(["hello", false]);
  });

  it("stops an endless body at the cap and hangs up", async () => {
    const cancel = vi.fn();
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new TextEncoder().encode("<tr>row</tr>")),
      cancel,
    });
    const { bytes, truncated } = await readCapped(new Response(endless), 30);
    expect([text(bytes), truncated]).toEqual(["<tr>row</tr><tr>row</tr><tr>ro", true]);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("reads a missing body as empty", async () => {
    expect(await readCapped(new Response(null), 5)).toEqual({ bytes: new Uint8Array(), truncated: false });
  });
});
