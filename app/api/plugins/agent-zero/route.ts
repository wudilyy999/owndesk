import { workerRequest } from "@/lib/worker-request"
import { savePluginSecrets, pluginSecretsSchema } from "@/lib/agent-zero-secrets"
import { z } from "zod"
import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { errorResponse, HttpError } from "@/lib/errors"
import { pluginConfigSchema, pluginNameSchema } from "@/lib/agent-zero"
import {
  installedAgentZeroPlugins,
  pluginCatalog,
  configureAgentZeroPlugin,
} from "@/lib/agent-zero-plugins"

export const runtime = "nodejs"
const headers = { "Cache-Control": "private, no-store" }
export async function GET(request: Request) {
  try {
    await requireOwner(request.headers)
    return Response.json(
      new URL(request.url).searchParams.has("catalog")
        ? await pluginCatalog()
        : await installedAgentZeroPlugins(),
      { headers }
    )
  } catch (error) {
    return errorResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request)
    await requireOwner(request.headers)
    const body = await request.text()
    if (body.length > 12000) throw new HttpError(413, "Plugin request too large")
    const { pluginInstallRequestSchema } = await import("@/lib/agent-zero-management")
    const input = pluginInstallRequestSchema.parse(JSON.parse(body))
    return Response.json(
      await workerRequest(request, "/internal/plugin-install", input, 620000),
      { headers }
    )
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PATCH(request: Request) {
  try {
    requireSameOrigin(request)
    await requireOwner(request.headers)
    const body = await request.text()
    if (body.length > 12000) throw new HttpError(413, "Plugin request too large")
    const input = z
      .object({
        id: pluginNameSchema,
        enabled: z.boolean().optional(),
        config: pluginConfigSchema.optional(),
        secrets: pluginSecretsSchema.optional(),
      })
      .parse(JSON.parse(body))
    if (input.secrets) await savePluginSecrets(input.id, input.secrets)
    if (input.enabled !== undefined && input.config)
      await configureAgentZeroPlugin(input.id, input.enabled, input.config)
    return Response.json(await installedAgentZeroPlugins(), { headers })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE(request: Request) {
  try {
    requireSameOrigin(request)
    await requireOwner(request.headers)
    const body = await request.text()
    if (Buffer.byteLength(body) > 12000)
      throw new HttpError(413, "Plugin request too large")
    return Response.json(
      await workerRequest(
        request,
        "/internal/plugin-uninstall",
        JSON.parse(body),
        620000
      ),
      { headers }
    )
  } catch (error) {
    return errorResponse(error)
  }
}
