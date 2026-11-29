const http = require("http");
const fs = require("fs");
const path = require("path");

const connectToDevice = require("../main");

const PUBLIC = path.join(__dirname, "..", "public");

const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/setup": ["setup.html", "text/html; charset=utf-8"],
  "/common.js": ["common.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"]
};

const readJson = request =>
  new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", chunk => {
      body += chunk;
      if (body.length > 1e5) {
        reject(Object.assign(new Error("Body too large"), { status: 413 }));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(Object.assign(new Error("Invalid JSON"), { status: 400 }));
      }
    });
    request.on("error", reject);
  });

const fail = (status, message) => Object.assign(new Error(message), { status });

// Bridges a browser to the device's TCP G-code interface:
//
//   GET  /api/status      { connected, host, port, info, setupHost }
//   GET  /api/events      the same, pushed as server-sent events
//   POST /api/connect     { host?, port?, timeout? }
//   POST /api/disconnect
//   POST /api/command     { command: "G28" } -> parsed response
//   GET  /api/wifi        { networks: [{ ssid, visible, stored }] }
//   POST /api/wifi        { ssid, password? } -> joins and stores it
//   POST /api/wifi/forget { ssid } ("*" forgets all)
module.exports = ({
  host = "line-us.local",
  port = 1337,
  // Where the device lives on its own Line-us-Setup network
  setupHost = "192.168.4.1",
  connect = connectToDevice
} = {}) => {
  const target = { host, port };
  const listeners = new Set();
  let device = null;
  let connecting = null;

  const status = () => ({
    connected: Boolean(device),
    host: target.host,
    port: target.port,
    info: device ? device.info : null,
    setupHost
  });

  const broadcast = () => {
    const data = `data: ${JSON.stringify(status())}\n\n`;
    listeners.forEach(response => response.write(data));
  };

  const disconnect = async () => {
    const current = device;
    device = null;
    if (current) {
      await current.disconnect();
    }
    broadcast();
  };

  const open = async options => {
    await disconnect();
    if (options.host) target.host = String(options.host);
    if (options.port) target.port = Number(options.port);

    const timeout = Number(options.timeout) || undefined;

    const opened = await connect({ ...target, timeout });
    opened.on("close", () => {
      if (device === opened) {
        device = null;
        broadcast();
      }
    });
    device = opened;
    broadcast();
  };

  const connected = () => {
    if (!device) {
      throw fail(409, "Not connected to Line-us");
    }
    return device;
  };

  const ssidOf = body => {
    if (typeof body.ssid !== "string" || !body.ssid) {
      throw fail(400, "ssid must be a non-empty string");
    }
    return body.ssid;
  };

  const routes = {
    "GET /api/status": async () => status(),

    "POST /api/connect": async body => {
      // Share one attempt between impatient clicks
      connecting = connecting || open(body).finally(() => (connecting = null));
      await connecting;
      return status();
    },

    "POST /api/disconnect": async () => {
      await disconnect();
      return status();
    },

    "POST /api/command": async ({ command }) => {
      if (typeof command !== "string" || !command.trim()) {
        throw fail(400, "command must be a non-empty string");
      }
      if (/[\r\n\0]/.test(command)) {
        throw fail(400, "command must be a single line");
      }
      return connected().send(command.trim());
    },

    "GET /api/wifi": async () => {
      const { STATUS, raw, ...found } = await connected().listNetworks();
      // 1 visible and stored, 2 visible, 3 stored but not visible
      const networks = Object.entries(found).map(([ssid, state]) => ({
        ssid,
        visible: state !== "3",
        stored: state !== "2"
      }));
      return { networks, raw };
    },

    "POST /api/wifi": async body => {
      const password = body.password == null ? "" : String(body.password);
      try {
        return await connected().addNetwork(ssidOf(body), password);
      } catch (e) {
        throw /not supported/.test(e.message) ? fail(400, e.message) : e;
      }
    },

    "POST /api/wifi/forget": async body => {
      try {
        return await connected().forgetNetwork(ssidOf(body));
      } catch (e) {
        throw /not supported/.test(e.message) ? fail(400, e.message) : e;
      }
    }
  };

  // Any web page can make a browser send requests to localhost, and
  // G-code can wipe the device. Only accept requests that come from
  // this server's own page.
  const isTrusted = request => {
    if (request.method === "GET") {
      return true;
    }
    const origin = request.headers.origin;
    const sameOrigin = !origin || new URL(origin).host === request.headers.host;
    const isJson = /^application\/json\b/.test(
      request.headers["content-type"] || ""
    );
    return sameOrigin && isJson;
  };

  const handle = async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const sendJson = (code, value) => {
      response.writeHead(code, { "Content-Type": "application/json" });
      response.end(JSON.stringify(value));
    };

    if (request.method === "GET" && FILES[pathname]) {
      const [file, type] = FILES[pathname];
      response.writeHead(200, {
        "Content-Type": type,
        "Cache-Control": "no-cache"
      });
      return fs.createReadStream(path.join(PUBLIC, file)).pipe(response);
    }

    if (request.method === "GET" && pathname === "/api/events") {
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache"
      });
      response.write(`data: ${JSON.stringify(status())}\n\n`);
      listeners.add(response);
      return request.on("close", () => listeners.delete(response));
    }

    const route = routes[`${request.method} ${pathname}`];
    if (!route) {
      return sendJson(404, { error: "Not found" });
    }
    if (!isTrusted(request)) {
      return sendJson(403, { error: "Cross-origin requests are not allowed" });
    }

    try {
      const body = request.method === "POST" ? await readJson(request) : {};
      sendJson(200, await route(body));
    } catch (e) {
      const code =
        e.status ||
        (e.name === "CommandError" ? 422 : 0) ||
        (e.name === "ConnectionError" ? 502 : 500);
      sendJson(code, { error: e.message, response: e.response });
    }
  };

  const server = http.createServer(handle);

  server.on("close", () => {
    listeners.forEach(response => response.end());
    disconnect().catch(() => {});
  });

  return server;
};
