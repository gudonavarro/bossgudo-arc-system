// Native ES module: Vite (used by the minifier) cannot be loaded through jiti.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { minifyLegacySource } from "../build/minify-legacy-script.ts";

const source = fs.readFileSync(new URL("../app/legacy/script.js", import.meta.url), "utf8");

/** Names of the script's function declarations, which inline onclick handlers call. */
function functionNames(code) {
  return new Set(
    [...code.matchAll(/(?:^|[;\n}\s])(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => match[1]),
  );
}

test("the minified page script keeps every function name and still parses", async () => {
  const minified = await minifyLegacySource(source);
  assert.doesNotThrow(() => new vm.Script(minified, { filename: "script.min.js" }));

  const before = functionNames(source);
  const after = functionNames(minified);
  const lost = [...before].filter((name) => !after.has(name));
  assert.ok(before.size > 100, "the source declares the page functions");
  assert.deepEqual(lost, [], "no function is renamed or dropped");
  // Spot-check a few names the HTML strings call directly.
  for (const name of ["setPage", "pickDate", "toggleBlock", "openPackageForm", "confirmDialog"]) {
    assert.ok(after.has(name), name);
  }
});

test("minifying makes the page script smaller", async () => {
  const minified = await minifyLegacySource(source);
  assert.ok(minified.length < source.length * 0.9, `${minified.length} vs ${source.length} bytes`);
});
