ALTER TABLE squads ADD COLUMN owner_id text,
  ADD COLUMN shared_note text NOT NULL DEFAULT '',
  ADD COLUMN entry_id text REFERENCES library_entries(id) ON DELETE SET NULL,
  ADD COLUMN revision integer NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE INDEX squads_owner_idx ON squads(owner_id,created_at);
