import { z } from "zod"

export const workstationAccessSchema = z.enum(["standard", "full", "unattended"])
export type WorkstationAccess = z.infer<typeof workstationAccessSchema>
