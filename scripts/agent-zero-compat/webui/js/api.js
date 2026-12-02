export async function callJsonApi(action, input = {}) {
  const response = await fetch(action.startsWith("/") ? action : `/api/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  const body = await response.json()
  if (!response.ok)
    throw new Error(body.error || body.message || `HTTP ${response.status}`)
  return body
}
export const fetchApi = callJsonApi
