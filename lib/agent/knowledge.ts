import { recallNotes } from "@/lib/companion/memory"
import { recallLibrary } from "@/lib/library"
import { knowledgeTools, noteQuery } from "./knowledge-schema"
import { type z } from "zod"
// Bind trusted identity at the call site. Both transports return the same model-visible receipt.
export function knowledgeFor(ownerId: string, agentId: string) {
  return {
    search_library: {
      ...knowledgeTools.search_library,
      execute: async (query: unknown) => ({
        entries: await recallLibrary(ownerId, query),
      }),
    },
    recall_memory: {
      ...knowledgeTools.recall_memory,
      execute: (query: z.infer<typeof noteQuery>) => recallNotes(agentId, query),
    },
  }
}
