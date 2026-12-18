/** The value as JSON holds it, without its undefined fields, which the server refuses in an RPC's output. */
export function json<A>(value: A): A {
  return JSON.parse(JSON.stringify(value))
}
