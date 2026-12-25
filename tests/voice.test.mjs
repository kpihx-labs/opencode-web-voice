import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { handleRequest } from "../server/stt.mjs";

const clientSrc = readFileSync(new URL("../web/v2-mic.js", import.meta.url), "utf8");

test("v2-mic.js UI/meta strings are English-only with auto default language", () => {
  assert.doesNotMatch(clientSrc, /Écoute|Dicter|Transcrire|Fermer Voice|Ouvrir Voice|Injecté|Champ prompt|indisponible|Bascule vers|Aucune parole/);
  assert.match(clientSrc, /const LANGS = \["auto", "fr-FR", "en-US"\]/);
  assert.match(clientSrc, /return currentLang === "auto" \? "fr-FR" : currentLang/);
  assert.match(clientSrc, /textarea\[aria-label="Prompt"\]:not\(\[inert\]\)/);
  assert.match(clientSrc, /data-opencode-composer-bar/);
});

test("v2-mic.js keeps Voice bar open after transcribeAndInject and awaits onstop before draining chunks", () => {
  const fnStart = clientSrc.indexOf("async function transcribeAndInject()");
  assert.ok(fnStart > 0);
  const fnBody = clientSrc.slice(fnStart, fnStart + 2200);
  const stopIdx = fnBody.indexOf("mr.stop()");
  const drainIdx = fnBody.indexOf("const chunks = recordedChunks");
  assert.ok(stopIdx > 0 && drainIdx > stopIdx, "recordedChunks must be read AFTER mr.stop() / onstop resolves");
  assert.doesNotMatch(fnBody, /panelOpen = false/, "transcribeAndInject must keep the bar open");
});

test("server/stt.mjs handles status, empty body 400, 404, and WAV transcription cleanly", async () => {
  const srv = createServer((req, res) => {
    void handleRequest(req, res, { prefix: "/__voice__/" });
  });
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const { port } = srv.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const statusRes = await fetch(`${base}/__voice__/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.ok, true);
    assert.equal(typeof statusJson.hexAvailable, "boolean");

    const notFound = await fetch(`${base}/__voice__/unknown`);
    assert.equal(notFound.status, 404);

    if (statusJson.hexAvailable) {
      const emptyRes = await fetch(`${base}/__voice__/stt`, { method: "POST", body: Buffer.alloc(0) });
      assert.equal(emptyRes.status, 400);

      // Minimal 0.5s silent 16kHz mono WAV -> Hex returns no-speech -> HTTP 200 { text: "", engine: "hex" }
      const sr = 16000;
      const n = 8000;
      const wav = Buffer.alloc(44 + n * 2);
      wav.write("RIFF", 0);
      wav.writeUInt32LE(36 + n * 2, 4);
      wav.write("WAVE", 8);
      wav.write("fmt ", 12);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(sr, 24);
      wav.writeUInt32LE(sr * 2, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write("data", 36);
      wav.writeUInt32LE(n * 2, 40);

      const sttRes = await fetch(`${base}/__voice__/stt?lang=auto`, {
        method: "POST",
        headers: { "content-type": "audio/wav" },
        body: wav,
      });
      assert.equal(sttRes.status, 200);
      const sttJson = await sttRes.json();
      assert.equal(sttJson.engine, "hex");
      assert.equal(typeof sttJson.text, "string");
    }
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
