// One loopback forward proxy for Bun, MCP clients and proxy-aware command line tools.
// Send the original host through the tunnel (including TLS SNI) but connect only to
// an address we checked. A redirect is a new request, subject to the same policy.
import { lookup } from "node:dns/promises"
import { once } from "node:events"
import { BlockList, connect, createServer, isIP, type Socket } from "node:net"

const intranet = new BlockList()
intranet.addSubnet("127.0.0.0", 8)
intranet.addSubnet("10.0.0.0", 8)
intranet.addSubnet("172.16.0.0", 12)
intranet.addSubnet("192.168.0.0", 16)
intranet.addAddress("::1", "ipv6")
intranet.addSubnet("fc00::", 7, "ipv6")

export function permitted(ip: string) {
  const family = isIP(ip)
  return family !== 0 && intranet.check(ip, family === 6 ? "ipv6" : "ipv4")
}

export async function listen() {
  const server = createServer((client) => {
    client.on("error", () => client.destroy())
    client.setTimeout(15000, () => client.destroy())
    const chunks: Buffer[] = []
    let size = 0
    function read(chunk: Buffer) {
      chunks.push(chunk)
      size += chunk.length
      const data = Buffer.concat(chunks, size)
      const end = data.indexOf("\r\n\r\n")
      if (end === -1 && size < 65536) return
      client.off("data", read)
      client.pause()
      if (end < 0 || end > 65536) return client.destroy()
      void relay(client, data.toString("latin1", 0, end), data.subarray(end + 4)).catch(() => reject(client))
    }
    client.on("data", read)
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Cannot bind the intranet proxy")
  server.unref()
  return { proxy: `http://127.0.0.1:${address.port}`, close: () => server.close() }
}

function reject(client: Socket) {
  client.end("HTTP/1.1 403 Public network disabled\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
}

async function relay(client: Socket, headers: string, tail: Buffer) {
  const lines = headers.split("\r\n")
  const parts = lines[0].split(" ")
  const tunnel = parts[0] === "CONNECT"
  const url = URL.parse(tunnel ? `https://${parts[1]}` : parts[1])
  if (!url || url.username || url.password || (!tunnel && url.protocol !== "http:")) return reject(client)
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, order: "ipv4first" })
  if (!addresses.length || addresses.some((item) => !permitted(item.address))) return reject(client)
  if (client.destroyed) return
  const upstream = connect({ host: addresses[0].address, port: Number(url.port || (tunnel ? 443 : 80)) })
  client.once("close", () => upstream.destroy())
  upstream.on("error", () => client.destroy())
  upstream.once("close", () => client.end())
  upstream.once("connect", () => {
    client.setTimeout(0)
    if (tunnel) client.write("HTTP/1.1 200 Connection Established\r\n\r\n")
    if (!tunnel) {
      const filtered = lines
        .slice(1)
        .filter((line) => !/^(proxy-authorization|proxy-connection|connection|host):/i.test(line))
      upstream.write(
        [
          `${parts[0]} ${url.pathname}${url.search} HTTP/1.1`,
          `Host: ${url.host}`,
          ...filtered,
          "Connection: close",
          "",
          "",
        ].join("\r\n"),
        "latin1",
      )
    }
    if (tail.length) upstream.write(tail)
    upstream.pipe(client)
    client.pipe(upstream)
    client.resume()
  })
}

export async function enable() {
  const server = await listen()
  for (const key of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "WS_PROXY", "WSS_PROXY", "NO_PROXY"]) {
    const value = key === "NO_PROXY" ? "127.0.0.1,localhost,::1" : server.proxy
    process.env[key] = value
    process.env[key.toLowerCase()] = value
  }
  process.env.OPENCODE_DISABLE_AUTOUPDATE = "1"
  process.env.OPENCODE_DISABLE_MODELS_FETCH = "1"
  process.env.PIP_NO_INDEX = "1"
  process.env.PIP_DISABLE_PIP_VERSION_CHECK = "1"
  process.env.UV_OFFLINE = "1"
  process.env.NPM_CONFIG_OFFLINE = "true"
  process.env.NPM_CONFIG_UPDATE_NOTIFIER = "false"
}
