import { z } from "zod"

export const workstationAccessSchema = z.enum(["standard", "full"])
export type WorkstationAccess = z.infer<typeof workstationAccessSchema>
