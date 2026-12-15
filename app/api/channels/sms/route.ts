import { errorResponse } from "@/lib/errors"
import { receiveSms } from "@/lib/channels/sms"
export async function POST(request: Request) {
  try {
    await receiveSms(request)
    return new Response("<Response/>", { headers: { "Content-Type": "text/xml" } })
  } catch (error) {
    return errorResponse(error)
  }
}
