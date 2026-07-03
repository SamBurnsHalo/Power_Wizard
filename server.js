const http = require("http");
const fs = require("fs/promises");
const path = require("path");
const { URL } = require("url");

const rootDir = __dirname;
const dataDir = path.join(rootDir, "data");
const stateFile = path.join(dataDir, "power-calculator-state.json");
const projectsFile = path.join(dataDir, "projects.js");
const distrosFile = path.join(dataDir, "distros.js");
const port = Number.parseInt(process.env.PORT || "4174", 10);

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon"
};

function defaultState() {
  return {
    draft: null,
    projects: []
  };
}

function defaultProjectsScript() {
  return "globalThis.POWER_PROJECTS = { \"draft\": null, \"projects\": [] };\n";
}

function defaultDistrosScript() {
  return "globalThis.POWER_DISTROS = [];\n";
}

async function readState() {
  try {
    const raw = await fs.readFile(stateFile, "utf8");
    const parsed = JSON.parse(raw);
    return {
      draft: parsed?.draft ?? null,
      projects: Array.isArray(parsed?.projects) ? parsed.projects : []
    };
  } catch {
    return defaultState();
  }
}

async function writeState(state) {
  await fs.mkdir(dataDir, { recursive: true });
  const payload = JSON.stringify({
    draft: state?.draft ?? null,
    projects: Array.isArray(state?.projects) ? state.projects : []
  }, null, 2);
  const tmpFile = `${stateFile}.tmp`;
  await fs.writeFile(tmpFile, payload, "utf8");
  await fs.rename(tmpFile, stateFile);
}

async function writeProjectsScript(state) {
  await fs.mkdir(dataDir, { recursive: true });
  const payload = `globalThis.POWER_PROJECTS = ${JSON.stringify({
    draft: state?.draft ?? null,
    projects: Array.isArray(state?.projects) ? state.projects : []
  }, null, 2)};\n`;
  const tmpFile = `${projectsFile}.tmp`;
  await fs.writeFile(tmpFile, payload, "utf8");
  await fs.rename(tmpFile, projectsFile);
}

async function writeDistros(distros) {
  await fs.mkdir(dataDir, { recursive: true });
  const payload = `globalThis.POWER_DISTROS = ${JSON.stringify(Array.isArray(distros) ? distros : [], null, 2)};\n`;
  const tmpFile = `${distrosFile}.tmp`;
  await fs.writeFile(tmpFile, payload, "utf8");
  await fs.rename(tmpFile, distrosFile);
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

async function serveFile(res, filePath) {
  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": contentTypes[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);

  if (requestUrl.pathname === "/api/state" && req.method === "GET") {
    sendJson(res, 200, await readState());
    return;
  }

  if (requestUrl.pathname === "/api/state" && (req.method === "PUT" || req.method === "POST")) {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      try {
        const parsed = JSON.parse(body || "{}");
        const nextState = {
          draft: parsed?.draft ?? null,
          projects: Array.isArray(parsed?.projects) ? parsed.projects : []
        };
        await writeState(nextState);
        await writeProjectsScript(nextState);
        sendJson(res, 200, nextState);
      } catch (error) {
        sendJson(res, 400, { error: "Invalid JSON payload" });
      }
    });
    return;
  }

  if (requestUrl.pathname === "/api/projects.js" && req.method === "GET") {
    try {
      const data = await fs.readFile(projectsFile, "utf8");
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(data);
    } catch {
      try {
        const legacy = await readState();
        const payload = `globalThis.POWER_PROJECTS = ${JSON.stringify(legacy, null, 2)};\n`;
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(payload);
      } catch {
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(defaultProjectsScript());
      }
    }
    return;
  }

  if (requestUrl.pathname === "/api/projects.js" && (req.method === "PUT" || req.method === "POST")) {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      try {
        const parsed = JSON.parse(body || "{}");
        const nextState = {
          draft: parsed?.draft ?? null,
          projects: Array.isArray(parsed?.projects) ? parsed.projects : []
        };
        await writeState(nextState);
        await writeProjectsScript(nextState);
        sendJson(res, 200, nextState);
      } catch (error) {
        sendJson(res, 400, { error: "Invalid JSON payload" });
      }
    });
    return;
  }

  if (requestUrl.pathname === "/api/distros.js" && req.method === "GET") {
    try {
      const data = await fs.readFile(distrosFile, "utf8");
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(data);
    } catch {
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(defaultDistrosScript());
    }
    return;
  }

  if (requestUrl.pathname === "/api/distros.js" && (req.method === "PUT" || req.method === "POST")) {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      try {
        const parsed = JSON.parse(body || "{}");
        const distros = Array.isArray(parsed?.distros) ? parsed.distros : [];
        await writeDistros(distros);
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(`globalThis.POWER_DISTROS = ${JSON.stringify(distros, null, 2)};\n`);
      } catch (error) {
        sendJson(res, 400, { error: "Invalid JSON payload" });
      }
    });
    return;
  }

  const filePath = path.resolve(rootDir, requestUrl.pathname === "/" ? "index.html" : `.${requestUrl.pathname}`);
  const relativePath = path.relative(rootDir, filePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }
  await serveFile(res, filePath);
});

server.listen(port, () => {
  console.log(`Power Calculator server running at http://127.0.0.1:${port}/`);
});
