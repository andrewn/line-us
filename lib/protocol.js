const parse = require("./parse");
const { CommandError } = require("./errors");

const LINE_ENDING = "\r\n\0";

const { EventEmitter } = require("events");

const isNumber = n => typeof n === "number" && Number.isFinite(n);

// The spec shows only bare values. The device quotes values with
// spaces in its own messages, so do the same and hope it reads them.
const quote = value => {
  value = String(value);
  if (/["\r\n\0]/.test(value)) {
    throw new Error("Quotes and line breaks are not supported in WiFi details");
  }
  return /\s/.test(value) ? `"${value}"` : value;
};

module.exports = class Protocol extends EventEmitter {
  constructor(connection) {
    super();
    this._connection = connection;
    this._pending = [];
    this.info = null;

    // The device says hello once on connection, then sends exactly
    // one response per command, in order
    this.ready = new Promise((resolve, reject) => {
      this._pending.push({ command: "hello", resolve, reject });
    }).then(hello => {
      this.info = hello;
      return hello;
    });
    this.ready.catch(() => {});

    connection.on("message", message => this._handleMessage(message));
    connection.on("error", e => this._failAll(e));
    connection.on("close", () => {
      this._failAll(new Error("Connection to Line-us closed"));
      this.emit("close");
    });
  }

  _handleMessage(message) {
    const pending = this._pending.shift();
    if (!pending) {
      return;
    }

    const response = parse(message);
    const expected = pending.command === "hello" ? "hello" : "ok";

    if (response.STATUS === expected) {
      pending.resolve(response);
    } else {
      pending.reject(new CommandError(pending.command, response));
    }
  }

  _failAll(error) {
    const pending = this._pending;
    this._pending = [];
    pending.forEach(({ reject }) => reject(error));
  }

  async disconnect() {
    return this._connection.close();
  }

  async send(command) {
    await this.ready;

    if (this._connection.destroyed) {
      throw new Error(
        "Cannot send message when underlying connection is closed"
      );
    }

    return new Promise((resolve, reject) => {
      this._pending.push({ command, resolve, reject });
      this._connection.send(`${command}${LINE_ENDING}`);
    });
  }

  async home() {
    return this.send("G28");
  }

  // z: 0 is pen down, 1000 is pen up
  async draw({ x, y, z }) {
    if (!isNumber(x) || !isNumber(y) || !isNumber(z)) {
      throw new Error(`x (${x}), y (${y}) and z (${z}) must be numbers.`);
    }

    return this.send(`G01 X${x} Y${y} Z${z}`);
  }

  // Lists visible and stored networks as SSID:n, where n is
  // 1 visible and stored, 2 visible, 3 stored but not visible
  async listNetworks() {
    return this.send("M587");
  }

  // In setup (red) mode the device joins the network straight away,
  // taking its access point (and this connection) down with it, so a
  // dropped connection or silence is the expected outcome.
  async addNetwork(ssid, password, { timeout = 20000 } = {}) {

    let timer;
    const silence = new Promise(resolve => {
      timer = setTimeout(resolve, timeout, { STATUS: "no-response" });
    });
    const command = password
      ? `M587 S${quote(ssid)} P${quote(password)}`
      : `M587 S${quote(ssid)}`;
    const sent = this.send(command).catch(e => {
      if (e.name === "CommandError") {
        throw e;
      }
      return { STATUS: "disconnected" };
    });

    return Promise.race([sent, silence]).finally(() => clearTimeout(timer));
  }

  // Pass "*" to forget every network
  async forgetNetwork(ssid) {
    return this.send(`M588 S${quote(ssid)}`);
  }

  async getPosition() {
    return this.send("M114");
  }

  async getCapabilities() {
    return this.send("M115");
  }
};
