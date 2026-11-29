class ConnectionError extends Error {
  constructor(host, port, cause) {
    const reason = cause && cause.code ? ` (${cause.code})` : "";
    super(`Cannot connect to Line-us at ${host}:${port}${reason}`, { cause });
    this.name = "ConnectionError";
  }
}

class CommandError extends Error {
  constructor(command, response) {
    super(`Line-us rejected "${command}": ${response.raw}`);
    this.name = "CommandError";
    this.command = command;
    this.response = response;
  }
}

module.exports = {
  ConnectionError,
  CommandError
};
