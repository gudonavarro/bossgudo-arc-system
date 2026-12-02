import { readFile } from "node:fs/promises";
import { minify, type Plugin } from "vite";

/**
 * Production builds ship app/legacy/script.js as text (it is imported with
 * ?raw and run as a <script>). This plugin minifies that text first.
 *
 * Only whitespace and comments are removed: names are not shortened and no
 * "unused" code is dropped, because the page's HTML strings call these
 * functions by name (onclick="setPage('shop')" and so on).
 */
const LEGACY_SCRIPT_ID = /app[\\/]legacy[\\/]script\.js\?raw$/;

export async function minifyLegacySource(code: string): Promise<string> {
  const result = await minify("script.js", code, {
    compress: false,
    mangle: false,
    module: false,
  });
  if (result.errors?.length) {
    throw new Error(`Could not minify the page script: ${result.errors[0]?.message ?? "unknown error"}`);
  }
  return result.code;
}

export function minifyLegacyScript(): Plugin {
  return {
    name: "bossgudo:minify-legacy-script",
    apply: "build",
    enforce: "pre",
    async load(id) {
      if (!LEGACY_SCRIPT_ID.test(id)) return null;
      const source = await readFile(id.replace(/\?raw$/, ""), "utf8");
      return `export default ${JSON.stringify(await minifyLegacySource(source))};`;
    },
  };
}
