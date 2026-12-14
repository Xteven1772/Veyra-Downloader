import { streamZipArchive, crc32 } from "../src/zip.ts";

Deno.test("streaming ZIP writes two entries with data descriptors and central directory", async () => {
  const dir = await Deno.makeTempDir({ prefix: "neon-zip-test-" });
  try {
    const one = new TextEncoder().encode("Veyra");
    const two = new TextEncoder().encode("Studio streaming ZIP");
    await Deno.writeFile(`${dir}/one.txt`, one);
    await Deno.writeFile(`${dir}/two.txt`, two);
    const stream = streamZipArchive([
      { path: `${dir}/one.txt`, name: "one.txt", size: one.length },
      { path: `${dir}/two.txt`, name: "folder/two.txt", size: two.length },
    ]);
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== 0x04034b50) throw new Error("Missing ZIP local file header");
    if (view.getUint16(6, true) !== 0x0808) throw new Error("ZIP must set UTF-8 and data-descriptor flags");
    if (view.getUint32(bytes.length - 22, true) !== 0x06054b50) throw new Error("Missing ZIP end-of-central-directory record");
    const end = bytes.length - 22;
    if (view.getUint16(end + 8, true) !== 2) throw new Error("Central directory should contain two files");
    const firstNameLength = view.getUint16(26, true);
    const firstDataOffset = 30 + firstNameLength;
    const descriptorOffset = firstDataOffset + one.length;
    if (view.getUint32(descriptorOffset, true) !== 0x08074b50) throw new Error("Missing first data descriptor");
    if (view.getUint32(descriptorOffset + 4, true) !== crc32(one)) throw new Error("Incorrect CRC for first file");
    if (bytes.length < one.length + two.length + 100) throw new Error("ZIP archive is unexpectedly small");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
