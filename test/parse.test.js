const { describe, test } = require("node:test");
const assert = require("node:assert/strict");

const parse = require("../lib/parse");
const { body, pairs, status } = parse;

describe("parse", () => {
  const hello = `hello VERSION:"1.0.1 Feb 11 2018 15:47:35" NAME:line-us SERIAL:990055`;
  const ok = "ok X:1000 Y:1000 Z:1000";
  const error = "error";

  test("knows about statuses", () => {
    assert.equal(status(hello), "hello");
    assert.equal(status(ok), "ok");
    assert.equal(status(error), "error");
  });

  test("knows about message body", () => {
    assert.equal(
      body(hello),
      `VERSION:"1.0.1 Feb 11 2018 15:47:35" NAME:line-us SERIAL:990055`
    );
    assert.equal(body(ok), "X:1000 Y:1000 Z:1000");
    assert.equal(body(error), "");
  });

  test("parses body into key/value pairs", () => {
    assert.deepEqual(pairs(body(hello)), {
      VERSION: "1.0.1 Feb 11 2018 15:47:35",
      NAME: "line-us",
      SERIAL: "990055"
    });
    assert.deepEqual(pairs(body(ok)), { X: "1000", Y: "1000", Z: "1000" });
    assert.deepEqual(pairs(body(error)), {});
  });

  test("parses hello message", () => {
    assert.deepEqual(parse(hello), {
      STATUS: "hello",
      raw: hello,
      VERSION: "1.0.1 Feb 11 2018 15:47:35",
      NAME: "line-us",
      SERIAL: "990055"
    });
  });
});
