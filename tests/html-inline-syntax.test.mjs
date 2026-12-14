import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

for (const file of ["index.html", "Ofertas.html", "admin.html"]) {
  test("scripts inline de " + file + " possuem sintaxe válida", async () => {
    const html = await readFile(new URL("../" + file, import.meta.url), "utf8");
    assert.match(html, /<html[\s>]/i);
    assert.match(html, /<\/html>/i);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    for (const [index, match] of scripts.entries()) {
      if (/\bsrc\s*=|application\/ld\+json|application\/json/i.test(match[1])) continue;
      if (match[2].trim()) new vm.Script(match[2], { filename: file + "#script-" + index });
    }
  });
}
