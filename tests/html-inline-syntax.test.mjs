import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const HTML_FILES = ["index.html", "Ofertas.html", "catalogo.html", "Cupons.html", "top-ofertas.html", "admin.html"];

for (const file of HTML_FILES) {
  test("todos os scripts inline de " + file + " possuem sintaxe válida no escopo global", async () => {
    const html = await readFile(new URL("../" + file, import.meta.url), "utf8");
    assert.match(html, /<html[\s>]/i);
    assert.match(html, /<\/html>/i);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
      .filter((match) => !/\bsrc\s*=|application\/ld\+json|application\/json/i.test(match[1]))
      .map((match) => match[2].trim())
      .filter(Boolean);
    for (const [index, source] of scripts.entries()) {
      new vm.Script(source, { filename: file + "#script-" + index });
    }
    if (scripts.length) {
      new vm.Script(scripts.join("\n;\n"), { filename: file + "#escopo-global-completo" });
    }
  });
}
