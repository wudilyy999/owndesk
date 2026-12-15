CREATE TABLE artifact_corrections (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  agent_id text NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  artifact_id text NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  rule jsonb NOT NULL,
  evaluation jsonb NOT NULL,
  recurring boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX artifact_corrections_active ON artifact_corrections(owner_id,agent_id,file_name) WHERE recurring AND revoked_at IS NULL;
--> statement-breakpoint
CREATE TABLE artifact_correction_checks (
  correction_id text NOT NULL REFERENCES artifact_corrections(id) ON DELETE CASCADE,
  artifact_id text NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('matched','recurred','unverified')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(correction_id,artifact_id)
);
