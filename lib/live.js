// Server-to-page streams over WebSocket, JSON messages only. A browser allows only six open
// Server-Sent Events connections per host, shared by every OBS source; WebSockets don't have that limit.

import { createHash } from "node:crypto";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"; // fixed by RFC 6455
const PING_MS = 15000;

/** Whether the request was addressed to this machine: blocks a website that points its own domain at 127.0.0.1. */
export const isLocal = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "");

function frame(opcode, payload = Buffer.alloc(0)) {
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  head[0] = 0x80 | opcode;
  return Buffer.concat([head, payload]);
}

/** Serve WebSocket paths. routes: path -> (client, params). client has send(object) and onClose(callback). */
export function serveLive(server, routes) {
  server.on("upgrade", (req, socket) => {
    socket.on("error", () => {}); // a close event always follows
    const url = new URL(req.url, "http://localhost");
    const route = routes[url.pathname];
    const key = req.headers["sec-websocket-key"];
    // Browsers let any website open a WebSocket here, so the page's origin has to be this server.
    if (!route || !key || !isLocal(req) || req.headers.origin !== `http://${req.headers.host}`) {
      return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
    const accept = createHash("sha1").update(key + GUID).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);

    const write = (data) => { if (socket.writable) socket.write(data); };
    const ping = setInterval(() => write(frame(9)), PING_MS);
    socket.on("close", () => clearInterval(ping));
    // Pages send nothing, so the only frames here are the browser's pong and close: short and masked.
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const size = 6 + (buf[1] & 0x7f);
        if (size > 6 + 125) return socket.destroy();
        if (buf.length < size) return;
        if ((buf[0] & 0x0f) === 8) return socket.end(frame(8));
        buf = buf.subarray(size);
      }
    });
    route({
      send: (message) => write(frame(1, Buffer.from(JSON.stringify(message)))),
      onClose: (callback) => socket.on("close", callback),
    }, url.searchParams);
  });
}
