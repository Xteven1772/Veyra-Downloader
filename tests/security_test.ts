import assert from "node:assert/strict";
import { validateLocalRequestHeaders } from "../src/security.ts";
import { DATA_DIR, PROJECT_ROOT, ensureSafeDownloadDirectory, resolveSafeExistingDownloadPath } from "../src/config.ts";

Deno.test("local security accepts localhost with same-origin requests", () => {
  const headers = new Headers({
    host: "localhost:8765",
    origin: "http://localhost:8765",
    "sec-fetch-site": "same-origin",
  });
  assert.equal(validateLocalRequestHeaders(headers, 8765), null);
});

Deno.test("local security accepts direct local requests without Origin or Referer", () => {
  const headers = new Headers({ host: "127.0.0.1:8765", "sec-fetch-site": "none" });
  assert.equal(validateLocalRequestHeaders(headers, 8765), null);
});

Deno.test("local security accepts a same-origin Referer with a normal page path", () => {
  const headers = new Headers({
    host: "localhost:8765",
    referer: "http://localhost:8765/index.html?view=studio",
    "sec-fetch-site": "same-origin",
  });
  assert.equal(validateLocalRequestHeaders(headers, 8765), null);
});

Deno.test("local security rejects LAN, DNS rebinding, malformed Host and cross-origin requests", () => {
  assert.ok(validateLocalRequestHeaders(new Headers({ host: "192.168.1.20:8765" }), 8765));
  assert.ok(validateLocalRequestHeaders(new Headers({ host: "attacker.example:8765" }), 8765));
  assert.ok(validateLocalRequestHeaders(new Headers({ host: "localhost:8765/path" }), 8765));
  assert.ok(validateLocalRequestHeaders(new Headers({ host: "localhost:8765@attacker.example" }), 8765));
  assert.ok(validateLocalRequestHeaders(new Headers({
    host: "localhost:8765",
    origin: "https://attacker.example",
    "sec-fetch-site": "cross-site",
  }), 8765));
  assert.ok(validateLocalRequestHeaders(new Headers({
    host: "localhost:8765",
    origin: "http://127.0.0.1:8765",
  }), 8765));
  assert.ok(validateLocalRequestHeaders(new Headers({
    host: "localhost:8765",
    referer: "https://attacker.example/steal",
  }), 8765));
});

Deno.test("real path validation rejects symlinks that leave the downloads folder", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-downloads-" });
  const outside = await Deno.makeTempDir({ prefix: "neon-outside-" });
  try {
    await Deno.writeTextFile(`${outside}/secret.txt`, "not for the library");
    await Deno.symlink(outside, `${root}/external`).catch(() => null);
    const resolved = await resolveSafeExistingDownloadPath(root, "external/secret.txt");
    // If the OS denies symlink creation (common under unprivileged Windows), the path is simply absent.
    assert.equal(resolved, null);
  } finally {
    await Deno.remove(root, { recursive: true }).catch(() => {});
    await Deno.remove(outside, { recursive: true }).catch(() => {});
  }
});

Deno.test("safe output directories reject symlinks that point outside downloads", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-downloads-output-" });
  const outside = await Deno.makeTempDir({ prefix: "neon-outside-output-" });
  try {
    await Deno.symlink(outside, `${root}/Estudio`).catch(() => null);
    if (await Deno.lstat(`${root}/Estudio`).then((stat) => stat.isSymlink).catch(() => false)) {
      await assert.rejects(() => ensureSafeDownloadDirectory(root, "Estudio/Audio/Metadatos"));
    }
  } finally {
    await Deno.remove(root, { recursive: true }).catch(() => {});
    await Deno.remove(outside, { recursive: true }).catch(() => {});
  }
});

Deno.test("safe path helpers reject parent traversal", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-downloads-traversal-" });
  try {
    await assert.rejects(() => ensureSafeDownloadDirectory(root, "../outside"));
    assert.equal(await resolveSafeExistingDownloadPath(root, "../secret.txt"), null);
    const created = await ensureSafeDownloadDirectory(root, "Estudio/Audio/Metadatos");
    assert.equal((await Deno.stat(created)).isDirectory, true);
  } finally {
    await Deno.remove(root, { recursive: true }).catch(() => {});
  }
});

Deno.test("file API never exposes the application's data directory", async () => {
  const relDataFile = "data/settings.example.json";
  const resolved = await resolveSafeExistingDownloadPath(PROJECT_ROOT, relDataFile);
  assert.equal(resolved, null);
  const dataDirName = DATA_DIR.split(/[\\/]/).pop() ?? "data";
  assert.equal(await resolveSafeExistingDownloadPath(PROJECT_ROOT, `${dataDirName}/settings.example.json`), null);
});
