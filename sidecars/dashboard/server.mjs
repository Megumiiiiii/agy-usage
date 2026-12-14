import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_FILE = path.join(__dirname, "index.html");
const BRAIN_DIR = path.join(os.homedir(), ".gemini", "antigravity", "brain");

// Cache parsed conversation summaries by transcript mtimeMs + size for <10ms refreshes
const parseCache = new Map();

function extractTitle(content) {
  if (typeof content !== "string" || !content.trim()) return "Untitled conversation";
  const match = content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  const raw = (match ? match[1] : content).replace(/\s+/g, " ").trim();
  if (!raw) return "Untitled conversation";
  return raw.length > 72 ? raw.slice(0, 71) + "…" : raw;
}

function parseTranscriptFile(convId, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return null;
  }

  const cacheKey = `${filePath}:${stat.mtimeMs}:${stat.size}`;
  if (parseCache.has(cacheKey)) {
    return parseCache.get(cacheKey);
  }

  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }

  let title = null;
  const turns = [];
  let firstTs = null;
  let lastTs = null;

  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (!line || line[0] !== "{") continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (!title && obj.type === "USER_INPUT" && obj.content) {
      title = extractTitle(obj.content);
    }

    const input = Number(obj.input_tokens || 0);
    const cacheRead = Number(obj.cache_read_tokens || 0);
    const output = Number(obj.output_tokens || 0);

    if (input > 0 || cacheRead > 0 || output > 0) {
      const ts = obj.created_at || stat.mtime.toISOString();
      const ms = Date.parse(ts) || stat.mtimeMs;
      if (firstTs === null || ms < firstTs) firstTs = ms;
      if (lastTs === null || ms > lastTs) lastTs = ms;

      turns.push({
        ts,
        ms,
        day: new Date(ms).toISOString().slice(0, 10),
        model: obj.model || "unknown",
        input,
        cacheRead,
        output,
      });
    }
  }

  const parsed = {
    conversationId: convId,
    title: title || convId.slice(0, 8),
    firstTs: firstTs || stat.birthtimeMs || stat.mtimeMs,
    lastTs: lastTs || stat.mtimeMs,
    turns,
  };

  parseCache.set(cacheKey, parsed);
  return parsed;
}

function aggregateUsage(range = "all") {
  const now = Date.now();
  let minMs = 0;
  if (range === "today") {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    minMs = d.getTime();
  } else if (range === "7d") {
    minMs = now - 7 * 86_400_000;
  } else if (range === "30d") {
    minMs = now - 30 * 86_400_000;
  }

  let totalInput = 0;
  let totalCacheRead = 0;
  let totalOutput = 0;
  let totalTurns = 0;
  let earliestMs = Infinity;
  let latestMs = 0;

  const byModel = new Map();
  const byDay = new Map();
  const conversations = [];

  let entries = [];
  try {
    entries = fs.readdirSync(BRAIN_DIR, { withFileTypes: true });
  } catch {
    entries = [];
  }

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const convId = ent.name;
    const transcriptPath = path.join(
      BRAIN_DIR,
      convId,
      ".system_generated",
      "logs",
      "transcript.jsonl",
    );
    const parsed = parseTranscriptFile(convId, transcriptPath);
    if (!parsed || parsed.turns.length === 0) continue;

    let convInput = 0;
    let convCacheRead = 0;
    let convOutput = 0;
    let convTurns = 0;
    let convLastMs = 0;
    const convModels = new Set();

    for (const t of parsed.turns) {
      if (t.ms < minMs) continue;

      convInput += t.input;
      convCacheRead += t.cacheRead;
      convOutput += t.output;
      convTurns += 1;
      if (t.ms > convLastMs) convLastMs = t.ms;
      convModels.add(t.model);

      totalInput += t.input;
      totalCacheRead += t.cacheRead;
      totalOutput += t.output;
      totalTurns += 1;
      if (t.ms < earliestMs) earliestMs = t.ms;
      if (t.ms > latestMs) latestMs = t.ms;

      // By Model
      const m = byModel.get(t.model) || {
        model: t.model,
        input: 0,
        cacheRead: 0,
        output: 0,
        turns: 0,
      };
      m.input += t.input;
      m.cacheRead += t.cacheRead;
      m.output += t.output;
      m.turns += 1;
      byModel.set(t.model, m);

      // By Day
      const d = byDay.get(t.day) || {
        day: t.day,
        input: 0,
        cacheRead: 0,
        output: 0,
        turns: 0,
      };
      d.input += t.input;
      d.cacheRead += t.cacheRead;
      d.output += t.output;
      d.turns += 1;
      byDay.set(t.day, d);
    }

    if (convTurns > 0) {
      conversations.push({
        id: convId,
        title: parsed.title,
        lastActive: new Date(convLastMs).toISOString(),
        models: Array.from(convModels),
        turns: convTurns,
        input: convInput,
        cacheRead: convCacheRead,
        output: convOutput,
        total: convInput + convCacheRead + convOutput,
      });
    }
  }

  const grandTotal = totalInput + totalCacheRead + totalOutput;
  const totalPromptTokens = totalInput + totalCacheRead;
  const cacheHitRate =
    totalPromptTokens > 0
      ? Number(((totalCacheRead / totalPromptTokens) * 100).toFixed(1))
      : 0;

  const models = Array.from(byModel.values())
    .map((m) => {
      const total = m.input + m.cacheRead + m.output;
      const prompt = m.input + m.cacheRead;
      return {
        ...m,
        total,
        cacheHitRate: prompt > 0 ? Number(((m.cacheRead / prompt) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.total - a.total);

  const daily = Array.from(byDay.values())
    .map((d) => ({ ...d, total: d.input + d.cacheRead + d.output }))
    .sort((a, b) => a.day.localeCompare(b.day));

  conversations.sort((a, b) => b.total - a.total);

  return {
    range,
    generatedAt: new Date().toISOString(),
    since: Number.isFinite(earliestMs) ? new Date(earliestMs).toISOString() : null,
    latest: latestMs > 0 ? new Date(latestMs).toISOString() : null,
    totals: {
      grandTotal,
      input: totalInput,
      cacheRead: totalCacheRead,
      output: totalOutput,
      cacheHitRate,
      conversations: conversations.length,
      turns: totalTurns,
      activeDays: daily.length,
    },
    models,
    daily,
    topConversations: conversations.slice(0, 25),
  };
}

function getHtml() {
  return fs.readFileSync(HTML_FILE, "utf8");
}

// Try official Antigravity sidecar_sdk first, fallback to direct HTTP server
let SidecarApp = null;
for (const candidate of [
  "sidecar_sdk",
  pathToFileURL(path.join(os.homedir(), ".gemini", "config", "node_modules", "sidecar_sdk", "index.mjs")).href,
  pathToFileURL(path.join(os.homedir(), ".gemini", "antigravity", "lib", "node_modules", "sidecar_sdk", "index.mjs")).href,
]) {
  try {
    const sdk = await import(candidate);
    if (sdk?.SidecarApp) {
      SidecarApp = sdk.SidecarApp;
      break;
    }
  } catch {
    // try next candidate
  }
}

const useSdk = Boolean(
  process.env.ANTIGRAVITY_LS_ADDRESS &&
  process.env.ANTIGRAVITY_CSRF_TOKEN &&
  process.env.ANTIGRAVITY_SIDECAR_WEB_PORT &&
  SidecarApp,
);

if (useSdk) {
  const app = new SidecarApp();
  app.page("/", () => getHtml());
  app.api("/api/usage", (data) => aggregateUsage(data?.range || "all"), "GET");
  await app.run();
  console.log("[agy-usage sidecar] registered and running via sidecar_sdk");
} else {
  const port = Number(
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PORT || 8788,
  );
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(getHtml());
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/usage") {
      const range = url.searchParams.get("range") || "all";
      const payload = aggregateUsage(range);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(payload));
      return;
    }
    res.writeHead(404);
    res.end("Not Found");
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`[agy-usage sidecar] listening on http://127.0.0.1:${port}`);
  });
}
