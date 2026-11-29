const { describe, test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const net = require("net");

const createServer = require("../lib/server");

const listen = server =>
  new Promise(resolve =>
    server.listen(0, "127.0.0.1", () => resolve(server.address().port))
  );

describe("server", () => {
  let device;
  let sockets;
  let server;
  let base;
  let received;

  const post = (path, body = {}, headers = {}) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body)
    });

  beforeEach(async () => {
    received = [];
    sockets = new Set();
    device = net.createServer(socket => {
      sockets.add(socket);
      socket.setEncoding("utf8");
      socket.write('hello VERSION:"3.0.0" NAME:line-us SERIAL:1\r\n\0');
      socket.on("data", data => {
        const command = data.replace(/\0/g, "").trim();
        received.push(command);
        if (command.startsWith("M587 S")) {
          return socket.destroy();
        }
        const replies = { BAD: "error nope", M587: "ok home:1 cafe:2 old:3" };
        socket.write(`${replies[command] || "ok X:1000 Y:1000 Z:1000"}\r\n\0`);
      });
    });
    const devicePort = await listen(device);

    server = createServer({ host: "127.0.0.1", port: devicePort });
    base = `http://127.0.0.1:${await listen(server)}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    sockets.forEach(socket => socket.destroy());
    await new Promise(resolve => device.close(resolve));
  });

  test("serves the test page", async () => {
    const response = await fetch(base);

    assert.equal(response.status, 200);
    assert.match(await response.text(), /Line-us test/);
  });

  test("serves the setup page and shared assets", async () => {
    const setup = await fetch(`${base}/setup`);
    const script = await fetch(`${base}/common.js`);
    const style = await fetch(`${base}/style.css`);

    assert.match(await setup.text(), /Line-us setup/);
    assert.match(script.headers.get("content-type"), /javascript/);
    assert.match(style.headers.get("content-type"), /css/);
  });

  test("connects, sends a command and disconnects", async () => {
    const connected = await (await post("/api/connect")).json();
    assert.equal(connected.connected, true);
    assert.equal(connected.info.NAME, "line-us");

    const response = await (await post("/api/command", { command: "G28" })).json();
    assert.deepEqual(received, ["G28"]);
    assert.equal(response.X, "1000");

    const disconnected = await (await post("/api/disconnect")).json();
    assert.equal(disconnected.connected, false);
  });

  test("refuses commands when not connected", async () => {
    const response = await post("/api/command", { command: "G28" });

    assert.equal(response.status, 409);
  });

  test("reports device errors", async () => {
    await post("/api/connect");
    const response = await post("/api/command", { command: "BAD" });

    assert.equal(response.status, 422);
    assert.match((await response.json()).error, /nope/);
  });

  test("reports a failed connection", async () => {
    const response = await post("/api/connect", { port: 1 });

    assert.equal(response.status, 502);
  });

  test("rejects multi-line commands", async () => {
    await post("/api/connect");
    const response = await post("/api/command", { command: "G28\nM171" });

    assert.equal(response.status, 400);
    assert.deepEqual(received, []);
  });

  test("rejects requests from other origins", async () => {
    await post("/api/connect");

    const crossOrigin = await post(
      "/api/command",
      { command: "G28" },
      { Origin: "http://evil.example" }
    );
    const formPost = await post(
      "/api/command",
      { command: "G28" },
      { "Content-Type": "text/plain" }
    );

    assert.equal(crossOrigin.status, 403);
    assert.equal(formPost.status, 403);
    assert.deepEqual(received, []);
  });

  test("lists WiFi networks", async () => {
    await post("/api/connect");
    const { networks } = await (await fetch(`${base}/api/wifi`)).json();

    assert.deepEqual(networks, [
      { ssid: "home", visible: true, stored: true },
      { ssid: "cafe", visible: true, stored: false },
      { ssid: "old", visible: false, stored: true }
    ]);
  });

  test("joins a WiFi network, expecting the device to leave", async () => {
    await post("/api/connect");
    const response = await post("/api/wifi", { ssid: "home", password: "pw" });

    assert.equal(response.status, 200);
    assert.equal((await response.json()).STATUS, "disconnected");
    assert.deepEqual(received, ["M587 Shome Ppw"]);
  });

  test("forgets a WiFi network", async () => {
    await post("/api/connect");
    await post("/api/wifi/forget", { ssid: "home" });

    assert.deepEqual(received, ["M588 Shome"]);
  });

  test("rejects WiFi details it cannot send safely", async () => {
    await post("/api/connect");
    const quotes = await post("/api/wifi", { ssid: 'my"wifi', password: "pw" });
    const missing = await post("/api/wifi", { password: "pw" });

    assert.equal(quotes.status, 400);
    assert.equal(missing.status, 400);
    assert.deepEqual(received, []);
  });

  test("quotes WiFi details that contain spaces", async () => {
    await post("/api/connect");
    await post("/api/wifi", { ssid: "my wifi", password: "pass word" });

    assert.deepEqual(received, ['M587 S"my wifi" P"pass word"']);
  });

  test("notices when the device goes away", async () => {
    await post("/api/connect");
    sockets.forEach(socket => socket.destroy());
    await new Promise(resolve => setTimeout(resolve, 50));

    const status = await (await fetch(`${base}/api/status`)).json();
    assert.equal(status.connected, false);
  });
});
