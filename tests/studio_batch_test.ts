import assert from "node:assert/strict";
import { createStudioOperationPlan, isStudioOperation } from "../src/studio.ts";

Deno.test("Studio accepts only known operations", () => {
  assert.equal(isStudioOperation("to_flac"), true);
  assert.equal(isStudioOperation("compress_mp4"), true);
  assert.equal(isStudioOperation("delete_everything"), false);
  assert.equal(isStudioOperation(null), false);
});

Deno.test("Studio operation plan uses safe output and machine-readable FFmpeg progress", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-studio-batch-" });
  try {
    await Deno.mkdir(`${root}/input`, { recursive: true });
    await Deno.writeFile(`${root}/input/sample.wav`, new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]));
    const plan = await createStudioOperationPlan(root, "input/sample.wav", "to_flac");
    assert.equal(plan.operation, "to_flac");
    assert.ok(plan.output.startsWith("Estudio/Audio/"));
    assert.ok(plan.args.includes("-progress"));
    assert.ok(plan.args.includes("pipe:1"));
    assert.ok(plan.args.includes("-nostats"));
    assert.ok(plan.args.includes(plan.outputPath));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("Studio operation plan rejects paths outside the downloads directory", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-studio-safe-" });
  try {
    await assert.rejects(
      createStudioOperationPlan(root, "../../outside.wav", "to_flac"),
      /ruta|válida/i,
    );
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
