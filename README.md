# line-us

Control a [Line-us](https://www.line-us.com) drawing robot from Node.js
over its G-code TCP interface (port 1337). No dependencies; needs Node 20.12+.

## REPL

    bin/line-us [host] [port]

`host` defaults to `line-us.local` (or `LINE_US_HOST`). If mDNS does not
resolve, pass the IP address from your router.

    line-us> await lineus.home()
    line-us> await lineus.draw({ x: 1000, y: 0, z: 0 })
    line-us> await lineus.getPosition()
    line-us> await lineus.send("M115")

## Library

    const connect = require("line-us");

    const lineus = await connect({ host: "line-us.local" });
    await lineus.draw({ x: 1000, y: 0, z: 0 });
    await lineus.disconnect();

Commands resolve with the parsed response and reject with a
`CommandError` if the device replies `error`.

## Coordinates

Units are roughly 0.1 mm. `z` is `0` for pen down and `1000` for pen up.
Home is `x: 1000, y: 1000, z: 1000`. The drawable area is approximately
`x` 650 to 1775 and `y` -1000 to 1000.

## Debugging

    NODE_DEBUG=line-us bin/line-us

## Tests

    npm test
