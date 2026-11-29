const net = require("net");
const { debuglog } = require("util");
const { EventEmitter } = require("events");

const { ConnectionError } = require("./errors");

const log = debuglog("line-us");

// Every message from the device is terminated with a NUL byte
const TERMINATOR = "\0";

module.exports = ({
  host = "line-us.local",
  port = 1337,
  timeout = 10000
} = {}) => {
  const api = new EventEmitter();
  const socket = net.createConnection({ host, port });
  let buffer = "";

  socket.setEncoding("utf8");
  socket.setNoDelay(true);

  // TCP is a stream: a chunk can hold part of a message or several
  socket.on("data", data => {
    buffer += data;

    let end;
    while ((end = buffer.indexOf(TERMINATOR)) !== -1) {
      const message = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);

      if (message) {
        log("receive %s", message);
        api.emit("message", message);
      }
    }
  });

  socket.on("close", () => api.emit("close"));

  api.send = message => {
    log("send %j", message);
    socket.write(message);
  };

  Object.defineProperty(api, "destroyed", {
    get() {
      return socket.destroyed;
    }
  });

  api.destroy = () => socket.destroy();

  // Close politely, but don't wait forever for the device to agree
  api.close = () =>
    new Promise(resolve => {
      if (socket.destroyed) {
        return resolve();
      }
      socket.once("close", resolve);
      socket.end();
      setTimeout(() => socket.destroy(), 1000).unref();
    });

  return new Promise((resolve, reject) => {
    const fail = cause => {
      socket.destroy();
      reject(new ConnectionError(host, port, cause));
    };

    socket.setTimeout(timeout, () =>
      fail(Object.assign(new Error("Timed out"), { code: "ETIMEDOUT" }))
    );

    socket.once("error", fail);

    socket.once("connect", () => {
      socket.setTimeout(0);
      socket.off("error", fail);
      socket.on("error", e => api.emit("error", e));
      resolve(api);
    });
  });
};
