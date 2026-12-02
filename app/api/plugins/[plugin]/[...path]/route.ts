import { randomUUID } from "node:crypto"
import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { installedAgentZeroPlugins } from "@/lib/agent-zero-plugins"
import { workerRequest } from "@/lib/worker-request"
import { HttpError, errorResponse } from "@/lib/errors"
export const runtime = "nodejs"
async function dispatch(
  request: Request,
  context: { params: Promise<{ plugin: string; path: string[] }> }
) {
  try {
    if (request.method !== "GET") requireSameOrigin(request)
    await requireOwner(request.headers)
    const rawParams = await context.params
    const params = { ...rawParams, plugin: rawParams.plugin.replaceAll("-", "_") },
      url = new URL(request.url)
    const installation = (await installedAgentZeroPlugins()).find(
      (item) => item.id === params.plugin && item.enabled
    )
    if (!installation) throw new HttpError(404, "Plugin is not enabled")
    if (
      url.searchParams.has("commit") &&
      url.searchParams.get("commit") !== installation.commit
    )
      throw new HttpError(409, "Plugin version changed; reopen its panel")
    const body = request.method === "GET" ? "" : await request.text()
    if (Buffer.byteLength(body) > 60000)
      throw new HttpError(413, "Plugin API input exceeds 60 KiB")
    const result = await workerRequest(
      request.method === "GET"
        ? new Request(request, {
            headers: new Headers([
              ...request.headers,
              ["Origin", new URL(request.url).origin],
            ]),
          })
        : request,
      "/internal/plugin-operation",
      {
        agentId: url.searchParams.get("agentId"),
        requestId: request.headers.get("X-Plugin-Request-ID") ?? randomUUID(),
        operation: {
          plugin: params.plugin,
          kind: "api",
          entry: `api/${params.path.join("/")}.py`,
          input: body ? JSON.parse(body) : Object.fromEntries(url.searchParams),
          httpMethod: request.method,
          contextId: url.searchParams.get("contextId") ?? undefined,
        },
      },
      620000
    )
    const api = result.additional.api
    return api.bodyBase64 !== undefined
      ? new Response(Buffer.from(api.bodyBase64, "base64"), {
          status: api.status,
          headers: {
            "Content-Type": api.contentType,
            "Cache-Control": "private, no-store",
          },
        })
      : Response.json(api.body, {
          status: api.status,
          headers: { "Cache-Control": "private, no-store" },
        })
  } catch (error) {
    return errorResponse(error)
  }
}
export const GET = dispatch,
  POST = dispatch,
  PUT = dispatch,
  PATCH = dispatch,
  DELETE = dispatch
