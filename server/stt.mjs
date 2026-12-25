/**
 * Standalone local Hex STT HTTP handler for opencode-web-voice.
 *
 * Mounted automatically by opencode-lens when declared in `lens.v2.plugin.json`
 * (`server` + `serverPrefix`), or runnable standalone (`node server/stt.mjs`).
 * Zero external dependencies — uses only Node.js built-ins and the `hex` CLI.
 */

import { execFile as execFileCb } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFile = promisify(execFileCb);

const HEX_BIN = process.env.VOICE_HEX_BIN || "hex";
const HEX_MODEL = process.env.VOICE_HEX_MODEL || "";
const HEX_TIMEOUT_MS = parseInt(process.env.VOICE_HEX_TIMEOUT_MS || "60000", 10);
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const PROBE_TTL_MS = 30_000;

let cachedHexAvailable = null;
let cachedProbeAt = 0;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": String(Buffer.byteLength(body, "utf8")),
  });
  res.end(body);
}

export async function checkHexAvailable(force = false) {
  const now = Date.now();
  if (!force && cachedHexAvailable !== null && now - cachedProbeAt < PROBE_TTL_MS) {
    return cachedHexAvailable;
  }
  try {
    const { stdout } = await execFile(HEX_BIN, ["--version"], { timeout: 2500 });
    cachedHexAvailable = Boolean(stdout.trim());
  } catch {
    cachedHexAvailable = false;
  }
  cachedProbeAt = Date.now();
  return cachedHexAvailable;
}

function readBody(req, maxBytes = MAX_AUDIO_BYTES) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let total = 0;
    let done = false;
    req.on("data", (chunk) => {
      if (done) return;
      total += chunk.length;
      if (total > maxBytes) {
        done = true;
        rejectBody(Object.assign(new Error("Audio payload too large"), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (done) return;
      done = true;
      resolveBody(Buffer.concat(chunks));
    });
    req.on("error", (err) => {
      if (done) return;
      done = true;
      rejectBody(err);
    });
  });
}

function extFromMime(mime) {
  const lower = String(mime || "").toLowerCase();
  if (lower.includes("wav")) return "wav";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  return "webm";
}

function parseHexJson(raw) {
  const str = String(raw || "").trim();
  const idx = str.indexOf("{");
  if (idx < 0) return null;
  try {
    return JSON.parse(str.slice(idx));
  } catch {
    return null;
  }
}

export async function transcribeWithHex(audio, { mime = "audio/webm", lang = "" } = {}) {
  const dir = join(tmpdir(), "opencode-web-voice");
  await mkdir(dir, { recursive: true });
  const ext = extFromMime(mime);
  const tmpPath = join(dir, `voice-${randomUUID()}.${ext}`);
  await writeFile(tmpPath, audio);

  const args = ["transcribe", tmpPath, "--json"];
  if (HEX_MODEL) {
    args.push("--model", HEX_MODEL);
    const cleanLang = String(lang || "").trim().toLowerCase();
    const shortLang = cleanLang && cleanLang !== "auto" ? cleanLang.split(/[-_]/)[0] : "";
    if (shortLang && HEX_MODEL !== "orukeet") {
      args.push("--language", shortLang);
    }
  }

  try {
    const { stdout } = await execFile(HEX_BIN, args, {
      timeout: Number.isFinite(HEX_TIMEOUT_MS) && HEX_TIMEOUT_MS > 0 ? HEX_TIMEOUT_MS : 60_000,
    });
    const parsed = parseHexJson(stdout);
    cachedHexAvailable = true;
    cachedProbeAt = Date.now();
    return { text: String(parsed?.text ?? "").trim(), engine: "hex" };
  } catch (err) {
    // Hex returns non-zero exit with JSON `{ code: "no-speech" }` for silent clips.
    const parsedErr = parseHexJson(err?.stdout) || parseHexJson(err?.stderr);
    if (parsedErr?.code === "no-speech") {
      cachedHexAvailable = true;
      cachedProbeAt = Date.now();
      return { text: "", engine: "hex" };
    }
    console.error("[opencode-web-voice/stt] hex transcribe failed:", err?.message || err, err?.stderr || "");
    throw err;
  } finally {
    await unlink(tmpPath).catch(() => undefined);
  }
}

export async function handleRequest(req, res, { prefix = "/__voice__/" } = {}) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const subPath = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname.replace(/^\/+/, "");

  if (req.method === "GET" && (subPath === "status" || subPath === "health")) {
    const force = url.searchParams.get("refresh") === "1";
    const hexAvailable = await checkHexAvailable(force);
    sendJson(res, 200, {
      ok: true,
      hexAvailable,
      engine: hexAvailable ? "hex" : "web",
      model: HEX_MODEL || null,
    });
    return;
  }

  if (req.method === "POST" && subPath === "stt") {
    const hexAvailable = await checkHexAvailable();
    if (!hexAvailable) {
      sendJson(res, 503, { error: "Hex CLI unavailable", hexAvailable: false });
      return;
    }
    try {
      const audio = await readBody(req);
      if (!audio.length) {
        sendJson(res, 400, { error: "Empty audio body" });
        return;
      }
      const mime = req.headers["content-type"] || "audio/webm";
      const lang = url.searchParams.get("lang") || "";
      const result = await transcribeWithHex(audio, { mime, lang });
      sendJson(res, 200, result);
    } catch (err) {
      const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
      sendJson(res, status, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = parseInt(process.env.VOICE_STT_PORT || "8766", 10);
  const srv = createServer((req, res) => {
    void handleRequest(req, res, { prefix: "/__voice__/" });
  });
  srv.listen(port, "127.0.0.1", () => {
    console.log(`opencode-web-voice STT server listening on http://127.0.0.1:${port}`);
  });
}
