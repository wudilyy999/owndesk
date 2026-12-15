CREATE TABLE health_snapshots (
  owner_id text PRIMARY KEY,
  revision text NOT NULL,
  cipher text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
