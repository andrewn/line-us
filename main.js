const connect = require("./lib/connect");
const Protocol = require("./lib/protocol");

const main = async options => {
  const connection = await connect(options);
  const protocol = new Protocol(connection);

  try {
    await protocol.ready;
  } catch (e) {
    connection.destroy();
    throw e;
  }

  return protocol;
};

module.exports = main;
