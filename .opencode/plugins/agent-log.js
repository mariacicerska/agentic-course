import { appendFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import { Plugin } from "@opencode/plugin"

const brief = (tool, args = {}) => {
  if (!args || typeof args !== "object") return {}

  const out = {}

  for (const key of ["filePath", "command", "pattern", "url", "name"]) {
    if (typeof args[key] === "string") {
      out[key] = args[key].slice(0, 200)
    }
  }

  return out
}

export default Plugin.define({
  id: "agent-log",

  async setup(ctx) {
    const dir = path.join(ctx.location.directory, ".agent-log")

    await ctx.tool.hook("execute.after", async (event) => {
      mkdirSync(dir, { recursive: true })

      const row = {
        ts: new Date().toISOString(),
        tool: event.tool,
        input: brief(event.tool, event.input),
        result: event.status,
        session: event.sessionID,
        source: "opencode",
      }

      appendFileSync(
        path.join(dir, "opencode.jsonl"),
        JSON.stringify(row) + "\n"
      )
    })
  },
})