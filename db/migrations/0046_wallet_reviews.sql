CREATE TABLE wallet_reviews (
 submission_id text NOT NULL REFERENCES task_requests(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 outcome text NOT NULL CHECK (outcome IN ('paid','not_charged','refunded','open')),
 currency text,
 amount numeric(20,4),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (submission_id,revision),
 CONSTRAINT wallet_review_amount CHECK (CASE WHEN outcome='paid' THEN amount IS NOT NULL AND amount>0 AND currency IS NOT NULL AND currency ~ '^[A-Z]{3}$' ELSE amount IS NULL AND currency IS NULL END)
);
