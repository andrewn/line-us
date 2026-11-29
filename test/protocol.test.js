const { describe, test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const net = require("net");

const connect = require("../main");
const { CommandError, ConnectionError } = require("../lib/errors");

const HELLO = `hello VERSION:"3.0.0 Jan 1 2020 00:00:00" NAME:line-us SERIAL:1\r\n\0`;

// A fake Line-us. `respond` gets each received command and a
// function to write raw bytes back.
const fakeDevice = respond =>
  new Promise(resolve => {
    const sockets = new Set();
    const server = net.createServer(socket => {
      sockets.add(socket);
      socket.setEncoding("utf8");
      socket.write(HELLO);

      let buffer = "";
      socket.on("data", data => {
        buffer += data;
        let end;
        while ((end = buffer.indexOf("\0")) !== -1) {
          const command = buffer.slice(0, end).trim();
          buffer = buffer.slice(end + 1);
          respond(command, bytes => socket.write(bytes), socket);
        }
      });
    });

    server.listen(0, "127.0.0.1", () =>
      resolve({
        port: server.address().port,
        close: () => {
          sockets.forEach(s => s.destroy());
          server.close();
        }
      })
    );
  });

describe("protocol", () => {
  let device;
  let lineus;
  let respond;

  beforeEach(async () => {
    respond = (command, write) => write("ok\r\n\0");
    device = await fakeDevice((...args) => respond(...args));
    lineus = await connect({ host: "127.0.0.1", port: device.port });
  });

  afterEach(async () => {
    await lineus.disconnect();
    device.close();
  });

  test("exposes the hello message", () => {
    assert.equal(lineus.info.NAME, "line-us");
    assert.equal(lineus.info.VERSION, "3.0.0 Jan 1 2020 00:00:00");
  });

  test("sends G-code and parses the response", async () => {
    const received = [];
    respond = (command, write) => {
      received.push(command);
      write("ok X:1000 Y:1000 Z:1000\r\n\0");
    };

    const response = await lineus.draw({ x: 1000, y: 1000, z: 1000 });

    assert.deepEqual(received, ["G01 X1000 Y1000 Z1000"]);
    assert.equal(response.STATUS, "ok");
    assert.equal(response.X, "1000");
  });

  test("handles a response split across packets", async () => {
    respond = (command, write) => {
      write("ok X:10");
      setTimeout(() => write("00 Y:0 Z:0\r\n\0"), 20);
    };

    const response = await lineus.getPosition();

    assert.deepEqual(
      { X: response.X, Y: response.Y, Z: response.Z },
      { X: "1000", Y: "0", Z: "0" }
    );
  });

  test("matches responses to commands in order", async () => {
    let count = 0;
    respond = (command, write) => write(`ok N:${count++}\r\n\0`);

    const responses = await Promise.all([
      lineus.home(),
      lineus.getPosition(),
      lineus.getCapabilities()
    ]);

    assert.deepEqual(responses.map(r => r.N), ["0", "1", "2"]);
  });

  test("rejects when the device reports an error", async () => {
    respond = (command, write) => write("error Out of range\r\n\0");

    await assert.rejects(lineus.draw({ x: 9999, y: 0, z: 0 }), CommandError);
  });

  test("rejects pending commands when the connection drops", async () => {
    respond = (command, write, socket) => socket.destroy();

    await assert.rejects(lineus.home(), /closed/);
  });

  test("stores a WiFi network", async () => {
    const received = [];
    respond = (command, write) => {
      received.push(command);
      write("ok\r\n\0");
    };

    const response = await lineus.addNetwork("my-ssid", "secret");

    assert.deepEqual(received, ["M587 Smy-ssid Psecret"]);
    assert.equal(response.STATUS, "ok");
  });

  test("treats the device leaving after M587 as expected", async () => {
    respond = (command, write, socket) => socket.destroy();

    const response = await lineus.addNetwork("my-ssid", "secret");

    assert.equal(response.STATUS, "disconnected");
  });

  test("gives up waiting if the device goes quiet after M587", async () => {
    respond = () => {};

    const response = await lineus.addNetwork("my-ssid", "secret", {
      timeout: 20
    });

    assert.equal(response.STATUS, "no-response");
  });

  test("lists WiFi networks", async () => {
    respond = (command, write) => write("ok my-ssid:1 other:2\r\n\0");

    const response = await lineus.listNetworks();

    assert.equal(response["my-ssid"], "1");
    assert.equal(response.other, "2");
  });

  test("rejects invalid coordinates", async () => {
    await assert.rejects(lineus.draw({ x: "a", y: 0, z: 0 }), /must be numbers/);
  });
});

test("fails with a ConnectionError when nothing is listening", async () => {
  await assert.rejects(connect({ host: "127.0.0.1", port: 1 }), ConnectionError);
});
