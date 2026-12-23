import { expect, test } from "bun:test"
import { Model } from "@opencode/core/model"
import { Provider } from "@opencode/core/provider"
import { explicitModels } from "@opencode/core/tool/plugin/explicit-models"
import { Document, Info } from "@opencode/schema/config"

const model = (providerID: string, id: string) => Model.Info.default(Provider.ID.make(providerID), Model.ID.make(id))
const named = (providerID: string, id: string) => ({
  model: { providerID: Provider.ID.make(providerID), model: Model.ID.make(id) },
})
const available = [model("openai", "large"), model("openai", "mini"), model("vs", "painter")]

test.each(["image_generate", "video_generate"] as const)(
  "%s counts only models the config lists or names",
  (setting) => {
    const explicit = (...infos: ConstructorParameters<typeof Info>[0][]) =>
      explicitModels(
        available,
        infos.map((info) => new Document({ type: "document", info: new Info(info) })),
        setting,
      ).map((item) => `${item.providerID}/${item.id}`)

    expect(explicit()).toEqual([])
    // Configuring a provider, or one of its chat models, doesn't configure the catalog's media models.
    expect(explicit({ providers: { openai: { models: { chat: {} } }, vs: {} } })).toEqual([])
    expect(explicit({ experimental: { [setting]: true } })).toEqual([])
    expect(
      explicit(
        { providers: { openai: { models: { large: {} } } } },
        { providers: { vs: { models: { painter: {} } } } },
      ),
    ).toEqual(["openai/large", "vs/painter"])
    expect(explicit({ experimental: { [setting]: named("openai", "mini") } })).toEqual(["openai/mini"])
    expect(explicit({ experimental: { [setting]: named("openai", "gone") } })).toEqual([])
    // Each tool reads its own setting.
    const other = setting === "image_generate" ? "video_generate" : "image_generate"
    expect(explicit({ experimental: { [other]: named("openai", "mini") } })).toEqual([])
  },
)
