CREATE TABLE meeting_actions (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  meeting_id text NOT NULL REFERENCES library_entries(id) ON DELETE CASCADE,
  followup_id text REFERENCES library_entries(id) ON DELETE SET NULL,
  assignee text NOT NULL,
  title text NOT NULL,
  due date NOT NULL,
  evidence text NOT NULL,
  connection_id text,
  calendar_status text NOT NULL DEFAULT 'ready' CHECK (calendar_status IN ('ready','pending','rejected','saved')),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX meeting_actions_entry_idx ON meeting_actions(owner_id,meeting_id,due);
