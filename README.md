# line-us

Control a [Line-us](https://www.line-us.com) drawing robot from Node.js
over its G-code TCP interface (port 1337). No dependencies; needs Node 20.12+.

## Test page

    npm start            # or: bin/line-us-server --host 192.168.1.50

Open http://127.0.0.1:1338/ for buttons to connect, home the arm, move
the pen, draw a test square and send raw G-code. The server relays
requests from the page to the device; `--help` lists the options.

http://127.0.0.1:1338/setup walks through getting the device onto your
WiFi: find it in setup mode, pick a network from a scan, enter the
password, then wait for it to appear on your network.

## REPL

    bin/line-us [host] [port]

`host` defaults to `line-us.local` (or `LINE_US_HOST`). If mDNS does not
resolve, pass the IP address from your router.

    line-us> await lineus.home()
    line-us> await lineus.draw({ x: 1000, y: 0, z: 0 })
    line-us> await lineus.getPosition()
    line-us> await lineus.send("M115")

## WiFi setup without the app

The device takes WiFi credentials over the same G-code interface.

1. Put it in setup mode: hold the button until the light flashes red.
2. Join the `Line-us-Setup` WiFi network from your computer.
3. Connect to the device at `192.168.4.1`. It waves its arm when the
   connection opens. Hand over the credentials. The setup page does
   all of this; from the REPL it is:

       bin/line-us 192.168.4.1
       line-us> await lineus.listNetworks()
       line-us> await lineus.addNetwork("my-ssid", "my-password")

The device then leaves setup mode to join your network, so the
connection dropping is normal. Blue light means it worked; flashing red
means the password was wrong and nothing was stored. The G-code spec
shows only bare values, so SSIDs and passwords containing spaces are
sent in double quotes, which is a guess at what the firmware accepts. The device is 2.4 GHz only.

`await lineus.forgetNetwork("my-ssid")` (or `"*"`) removes stored
networks.

## Library

    const connect = require("line-us");

    const lineus = await connect({ host: "line-us.local" });
    await lineus.draw({ x: 1000, y: 0, z: 0 });
    await lineus.disconnect();

Commands resolve with the parsed response and reject with a
`CommandError` if the device replies `error`.

## Coordinates

100 units are 5 mm. `z` below 500 is pen down; use `0` for down and
`1000` for up. `draw` sends `G01`, a straight line at drawing speed.
Home is `x: 1000, y: 1000, z: 1000`. The app's drawing area is `x` 650 to 1775 and `y` -1000 to 1000
([diagram](https://github.com/Line-us/Line-us-Programming/blob/master/Documentation/LineUsDrawingArea.pdf)).

## Debugging

    NODE_DEBUG=line-us bin/line-us

## Tests

    npm test
