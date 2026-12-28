// Loaded by the private Node runtime before document scripts. Cover both direct
// IPs and the actual addresses returned by DNS for nested requests and redirects.
const net = require("node:net")
const dns = require("node:dns")
const udp = require("node:dgram")
const targets = new net.BlockList()
targets.addSubnet("127.0.0.0", 8)
targets.addSubnet("10.0.0.0", 8)
targets.addSubnet("172.16.0.0", 12)
targets.addSubnet("192.168.0.0", 16)
targets.addAddress("::1", "ipv6")
targets.addSubnet("fc00::", 7, "ipv6")

function allowed(host) {
  return targets.check(host, net.isIPv6(host) ? "ipv6" : "ipv4")
}
function refused() {
  return Object.assign(new Error("shiyou: public network disabled"), { code: "EACCES" })
}
function lookup(name, options, callback) {
  dns.lookup(name, options, (error, result, family) => {
    if (error) return callback(error)
    const safe = Array.isArray(result) ? result.every((item) => allowed(item.address)) : allowed(result)
    if (!safe) return callback(refused())
    callback(null, result, family)
  })
}
if (!process.versions.bun) {
  const connect = net.Socket.prototype.connect
  net.Socket.prototype.connect = function (...args) {
    const [options, callback] = Array.isArray(args[0]) ? args[0] : net._normalizeArgs(args)
    if (options.path) return connect.apply(this, args)
    const host = options.host || "localhost"
    if (net.isIP(host) && !allowed(host)) throw refused()
    return connect.call(this, { ...options, lookup }, callback)
  }
  for (const method of ["connect", "send"]) {
    const original = udp.Socket.prototype[method]
    udp.Socket.prototype[method] = function (...args) {
      const dest = args.slice(method === "send" ? 1 : 0).find((arg) => typeof arg === "string")
      if (dest && !allowed(dest)) throw refused()
      return original.apply(this, args)
    }
  }
}
