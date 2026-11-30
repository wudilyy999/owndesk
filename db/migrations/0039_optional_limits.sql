-- Step and daily life limits are optional: no value means no limit.
ALTER TABLE companions ALTER COLUMN life_daily_budget_micros DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE companions ALTER COLUMN life_daily_budget_micros DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE companions ALTER COLUMN life_session_max_steps DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE companions ALTER COLUMN life_session_max_steps DROP DEFAULT;
--> statement-breakpoint
-- The old defaults were filled in automatically, never chosen by the owner
UPDATE companions SET life_daily_budget_micros=NULL WHERE life_daily_budget_micros=100000;
--> statement-breakpoint
UPDATE companions SET life_session_max_steps=NULL WHERE life_session_max_steps=25;
--> statement-breakpoint
ALTER TABLE routines ALTER COLUMN budget SET DEFAULT '{}'::jsonb;
--> statement-breakpoint
UPDATE routines SET budget=budget-'maxSteps' WHERE budget->>'maxSteps'='40';
--> statement-breakpoint
UPDATE objectives SET budget=budget-'roundMaxSteps' WHERE budget->>'roundMaxSteps'='40';
--> statement-breakpoint
DELETE FROM settings WHERE key='agent.maxSteps' AND value='40';