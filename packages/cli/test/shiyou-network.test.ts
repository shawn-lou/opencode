import { expect, test } from "bun:test"
import { listen, permitted } from "../src/services/shiyou-network"

test("shiyou permits loopback and private networks, including mapped IPv4", () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.1",
    "::1",
    "fc00::1",
    "fd00::1",
    "::ffff:10.0.0.1",
  ])
    expect(permitted(ip)).toBeTrue()
  for (const ip of [
    "172.15.0.1",
    "172.32.0.1",
    "192.0.2.1",
    "169.254.169.254",
    "0.0.0.0",
    "100.64.0.1",
    "::",
    "2001:db8::1",
    "::ffff:c000:201",
    "example.invalid",
  ])
    expect(permitted(ip)).toBeFalse()
})

test("shiyou forwards local POST bodies and checks HTTP, TLS tunnels and redirects", async () => {
  const service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (new URL(request.url).pathname === "/redirect") return Response.redirect("http://192.0.2.17/blocked")
      return new Response(`${request.method} ${request.url} ${await request.text()}`)
    },
  })
  const network = await listen()
  const before = { NO_PROXY: process.env.NO_PROXY, no_proxy: process.env.no_proxy }
  try {
    process.env.NO_PROXY = ""
    process.env.no_proxy = ""
    const request = { proxy: network.proxy }
    const url = new URL("/mcp?transport=http", service.url)
    const result = await fetch(url, { ...request, method: "POST", body: "initialize" })
    expect(await result.text()).toBe(`POST ${url} initialize`)
    for (const value of [
      "http://192.0.2.17/",
      "http://[::ffff:c000:201]/",
      "http://[2001:db8::1]/",
      new URL("/redirect", service.url),
    ])
      expect((await fetch(value, request)).status).toBe(403)
    await expect(fetch("https://192.0.2.17/", request)).rejects.toThrow("403")
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]
      if (value !== undefined) process.env[key] = value
    }
    network.close()
    service.stop(true)
  }
})
