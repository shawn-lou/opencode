import type { Document, Entry } from "@opencode/schema/config"
import { startedByShiyou } from "@opencode/util/shiyou-user-env"
import type { Model } from "../../model.js"

/**
 * shiyou: fork-only. The media models a generation tool is offered for, and picks from by itself. A provider that shares
 * its ID with a catalog one, or a key in the environment, brings in the catalog's image and video models too, which the
 * user's API may not serve. So the desktop's server counts only the models the user configured.
 */
export function offeredModels(available: readonly Model.Info[], entries: readonly Entry[], setting: Setting) {
  return startedByShiyou() ? explicitModels(available, entries, setting) : available
}

type Setting = "image_generate" | "video_generate"

/** The models a config document lists under their provider, or names in `experimental.<setting>.model`. */
export function explicitModels(available: readonly Model.Info[], entries: readonly Entry[], setting: Setting) {
  const documents = entries.filter((entry): entry is Document => entry.type === "document")
  const value = documents.findLast((entry) => entry.info.experimental?.[setting] !== undefined)?.info.experimental?.[
    setting
  ]
  const named = typeof value === "object" ? value.model : undefined
  return available.filter(
    (model) =>
      (named?.providerID === model.providerID && named.model === model.id) ||
      documents.some((entry) => entry.info.providers?.[model.providerID]?.models?.[model.id] !== undefined),
  )
}
