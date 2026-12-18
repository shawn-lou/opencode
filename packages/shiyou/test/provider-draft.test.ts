import { describe, expect, test } from "bun:test"
import drafts from "../../desktop/plugins/shiyou/provider_draft.js"
import { CustomProvider, normalize, validate } from "../src/providers/model"
import { Schema } from "effect"

// The desktop plugin's editor logic (packages/desktop/plugins/shiyou), checked against the server plugin's own model.
const decode = Schema.decodeUnknownSync(CustomProvider)

const provider: CustomProvider = {
  id: "gateway",
  name: "Gateway",
  protocol: "openai-chat",
  baseURL: "https://llm.example.com/v1",
  apiKey: "sk-test",
  models: [
    { id: "a", name: "A", thinking: { type: "model" } },
    { id: "b", name: "", thinking: { type: "off" }, context: 128_000 },
    { id: "c", name: "", thinking: { type: "level", level: "high" }, output: 8_000 },
    { id: "d", name: "", thinking: { type: "level", level: "xhigh" } },
  ],
}

describe("the provider editor", () => {
  test("shows a saved provider and saves it back unchanged", () => {
    const result = drafts.providerOf(drafts.draftOf(provider))

    expect(decode(result.provider)).toStrictEqual(provider)
    expect(result.rows).toEqual([0, 1, 2, 3])
  })

  test("leaves out empty rows and keeps track of which row a model came from", () => {
    const draft = drafts.draftOf(provider)
    draft.models.splice(1, 0, drafts.emptyModel())
    const result = drafts.providerOf(draft)

    expect(result.provider.models).toHaveLength(4)
    expect(result.rows).toEqual([0, 2, 3, 4])
  })

  test("sends a limit that is no whole number as one the server refuses", () => {
    const draft = drafts.draftOf(provider)

    for (const context of ["12k", "-1", "1.5", "0", "99999999999999999999"]) {
      draft.models[0].context = context
      expect(validate(normalize(decode(drafts.providerOf(draft).provider)), [])).toEqual({
        key: "error.model.limit",
        model: 0,
      })
    }
  })

  test("makes an ID from a name", () => {
    expect(drafts.slug("My Company API!")).toBe("my-company-api")
    expect(drafts.slug("识油 网关")).toBe("")
  })

  test("shows where requests go", () => {
    const draft = { ...drafts.draftOf(), baseURL: " https://a.example/v1/ ", protocol: "anthropic" }

    expect(drafts.exampleURL(draft)).toBe("https://a.example/v1/messages")
  })
})
