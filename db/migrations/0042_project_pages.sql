CREATE TABLE project_pages (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  title text NOT NULL,
  routine_id text REFERENCES routines(id) ON DELETE SET NULL,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE project_page_rows (
  page_id text NOT NULL REFERENCES project_pages(id) ON DELETE CASCADE,
  entry_id text NOT NULL REFERENCES library_entries(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id,entry_id)
);
