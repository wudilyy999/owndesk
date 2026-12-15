ALTER TABLE library_mail_watches ADD COLUMN completion text NOT NULL DEFAULT 'reply'
  CHECK (completion IN ('reply', 'quote', 'manual'));
