// Real isolated PostgreSQL, source repository, issue provenance and manual adoption/rollback.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { mkdir, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import pg from "pg"
import { checkPersonalFiles, type PersonalRun } from "@/lib/evolution/personal-suite"
import { comparePersonalRuns } from "@/lib/evolution/comparison"
import { personalFixtureFiles } from "./helpers/personal-agent-fixture"
process.loadEnvFile(".env")
const database = `agent_personal_evolution_${randomUUID().replaceAll("-", "")}`,
  directory = path.resolve("data/experiments", database)
await mkdir(directory, { recursive: true })
const url = new URL(process.env.DATABASE_URL!),
  admin = new pg.Client({ connectionString: url.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${database}"`)
url.pathname = `/${database}`
Object.assign(process.env, {
  DATABASE_URL: url.toString(),
  EVOLUTION_DIR: path.join(directory, "evolution"),
  INSTALL_ID: randomUUID(),
})
let passed = false
const checks: string[] = []
try {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
    env: process.env,
    stdio: "pipe",
  })
  const { pool } = await import("@/db"),
    { closeDurableClient } = await import("@/lib/durable")
  const { setEvolutionEnabled, readImprovement, updateImprovement } =
    await import("@/lib/evolution/store")
  const { collectWeaknesses, recordWeakness, listWeaknesses, decideWeakness } =
    await import("@/lib/evolution/weaknesses")
  const {
    startManualImprovement,
    manualHistory,
    rollbackManual,
    adoptManualImprovement,
  } = await import("@/lib/evolution/manual-evolution")
  const { adoptImprovement, dispatchAutoAdoption } =
    await import("@/lib/evolution/improvements")
  const { readPersonalSuite } = await import("@/lib/evolution/personal-evaluation")
  const { listManuals } = await import("@/lib/manuals")
  const owner = "personal-owner",
    agent = randomUUID(),
    repo = path.join(process.env.EVOLUTION_DIR!, "versions.git")
  execFileSync("git", ["init", "--bare", "-q", repo])
  const tree = execFileSync("git", ["--git-dir", repo, "mktree"], {
    input: "",
    encoding: "utf8",
  }).trim()
  const commit = execFileSync(
    "git",
    [
      "--git-dir",
      repo,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@localhost",
      "commit-tree",
      tree,
      "-m",
      "personal baseline",
    ],
    { encoding: "utf8" }
  ).trim()
  execFileSync("git", ["--git-dir", repo, "update-ref", "refs/heads/upstream", commit])
  await pool.query(
    "INSERT INTO owners(id,user_id,time_zone,created_at) VALUES(1,$1,'UTC',now())",
    [owner]
  )
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Personal','Companion','test','custom/local',now(),now())",
    [agent]
  )
  await (
    await import("@/lib/companion/store")
  ).updateCompanion(owner, agent, { typingPace: "off" })
  await pool.query(
    "INSERT INTO agent_versions(id,label,source_revision,git_commit,web_image_id,worker_image_id,images,status,created_at) VALUES('base','base',$1,$1,'web','worker','{}','active',now())",
    [commit]
  )
  const failedTasks = []
  for (const number of [1, 2]) {
    const id = randomUUID()
    failedTasks.push(id)
    await pool.query(
      "INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,error,completion_contract,config_snapshot,budget,created_at,updated_at) VALUES($1,$2,$3,'web',$1,'{}','synthetic','failed',$4,'{}','{}','{}',now(),now())",
      [id, owner, agent, `Report operation failed at attempt ${number}`]
    )
  }
  await setEvolutionEnabled(true)
  const initialObjectives = Number(
    (await pool.query("SELECT count(*) FROM objectives")).rows[0].count
  )
  await pool.query(
    `CREATE FUNCTION reject_personal_state() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.key LIKE 'evolution.improvement.%' AND NEW.value::jsonb->>'title'='atomic probe' THEN RAISE EXCEPTION 'state write rejected'; END IF; RETURN NEW; END $$`
  )
  await pool.query(
    "CREATE TRIGGER reject_personal_state BEFORE INSERT ON settings FOR EACH ROW EXECUTE FUNCTION reject_personal_state()"
  )
  await assert.rejects(
    (await import("@/lib/evolution/improvements")).createImprovement(
      owner,
      agent,
      {
        title: "atomic probe",
        request: "test transactional admission",
        checklist: ["state is atomic"],
        budget: {},
        personalEvaluation: { priority: "quality" },
      },
      randomUUID()
    ),
    (error) =>
      String((error as Error & { cause?: Error }).cause?.message).includes(
        "state write rejected"
      )
  )
  assert.equal(
    Number((await pool.query("SELECT count(*) FROM objectives")).rows[0].count),
    initialObjectives
  )
  assert.equal(
    Number(
      (
        await pool.query(
          "SELECT count(*) FROM settings WHERE key LIKE 'evolution.suite.%'"
        )
      ).rows[0].count
    ),
    0
  )
  await pool.query("DROP TRIGGER reject_personal_state ON settings")
  await pool.query("DROP FUNCTION reject_personal_state()")
  checks.push(
    "improvement objective, suite and state roll back together when admission fails"
  )
  await setEvolutionEnabled(false)
  assert.equal(await collectWeaknesses(), 0)
  await setEvolutionEnabled(true)
  assert.equal(await collectWeaknesses(), 2)
  assert.equal(await collectWeaknesses(), 0)
  const issues = await listWeaknesses(owner)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].sources.length, 2)
  assert.deepEqual(issues[0].sources.map((s) => s.id).sort(), failedTasks.sort())
  checks.push(
    "failed tasks merged; disabled collector and cursor replay make no new records"
  )
  const issue = issues[0]
  const sources = await Promise.all(
    Array.from({ length: 8 }, async () => {
      const id = randomUUID()
      await pool.query(
        "INSERT INTO companion_messages(id,agent_id,role,kind,content,channel,created_at) VALUES($1,$2,'user','text','Please fix the report','web',now())",
        [id, agent]
      )
      return id
    })
  )
  await Promise.all(
    sources.map((id) =>
      recordWeakness({
        ownerId: owner,
        agentId: agent,
        component: "runtime",
        symptom: "report failed",
        issueId: issue.id,
        source: { id, kind: "correction" },
      })
    )
  )
  await recordWeakness({
    ownerId: owner,
    agentId: agent,
    component: "runtime",
    symptom: "report failed",
    issueId: issue.id,
    source: { id: sources[0], kind: "correction" },
  })
  assert.equal((await listWeaknesses(owner))[0].sources.length, 10)
  await assert.rejects(
    recordWeakness({
      ownerId: "other",
      agentId: agent,
      component: "runtime",
      symptom: "report failed",
      issueId: issue.id,
      source: { id: randomUUID(), kind: "correction" },
    }),
    { status: 404 }
  )
  const proposed = await Promise.all([
    decideWeakness(owner, issue.id, "start"),
    decideWeakness(owner, issue.id, "start"),
  ])
  assert.equal(proposed[0].improvementId, proposed[1].improvementId)
  assert.equal((await listWeaknesses(owner))[0].sources.length, 10)
  await updateImprovement(proposed[0].improvementId!, (v) => {
    v.status = "adopted"
    v.adoption = {
      versionId: "resolved",
      roundNo: 1,
      at: new Date().toISOString(),
      outcome: "healthy",
    }
  })
  await recordWeakness({
    ownerId: owner,
    agentId: agent,
    component: "runtime",
    symptom: "report failed",
    issueId: issue.id,
    source: { id: randomUUID(), kind: "correction" },
  })
  const reopened = (await listWeaknesses(owner))[0]
  assert.equal(reopened.cycle, 2)
  assert.deepEqual(reopened.previousImprovements, [proposed[0].improvementId])
  assert.equal(reopened.status, "open")
  checks.push(
    "concurrent corrections retain all sources; proposals are idempotent; recurrence starts a new cycle"
  )
  const manualId = randomUUID(),
    manual = {
      id: manualId,
      ownerId: owner,
      name: "Synthetic report",
      description: "Create and verify reports",
      body: "Write the requested report and verify it.",
      sourceTaskId: failedTasks[0],
      sourceVerification: "program_checked",
      parameters: [],
      humanInvolvement: false,
      enabled: true,
      savedAt: new Date().toISOString(),
    }
  await pool.query("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())", [
    `manual.${manualId}`,
    JSON.stringify(manual),
  ])
  async function ready(requestId: string, autoAdopt = false) {
    const objective = await startManualImprovement(
        owner,
        agent,
        manualId,
        "Check report totals before completing",
        requestId,
        autoAdopt
      ),
      improvement = (await readImprovement(objective.id))!,
      suite = await readPersonalSuite(objective.id, owner)
    const run = (variant: string): PersonalRun => ({
      suiteId: suite.id,
      model: "local/test",
      source: commit,
      variant,
      startedAt: "start",
      finishedAt: "finish",
      results: suite.cases.map((c) => ({
        caseId: c.id,
        taskId: randomUUID(),
        status: "completed",
        checks: [
          ...checkPersonalFiles(c, personalFixtureFiles(c.prompt)),
          ...(c.preview
            ? [
                {
                  name: "date filter in delivered preview",
                  required: true,
                  passed: true,
                  detail: "comparison fixture",
                },
              ]
            : []),
          {
            name: "selected manual loaded",
            required: true,
            passed: true,
            detail: "confirmed tool receipt",
          },
        ],
        artifacts: [],
        humanInterventions: 0,
        costMicros: 0,
        durationMs: 1000,
      })),
    })
    const baseline = run("base"),
      candidateRun = run("candidate"),
      candidate = {
        roundNo: 1,
        branch: "manual/test",
        taskId: randomUUID(),
        parent: commit,
        commit,
        phase: "done" as const,
        versionId: objective.id,
        claim: improvement.manualRevision!.request,
        manualDraft: {
          name: manual.name,
          description: manual.description,
          body: manual.body + " Verify totals independently.",
        },
        personalRun: candidateRun,
        evaluation: {
          passed: true,
          suiteRevision: commit,
          stages: [],
          acceptance: [],
          startedAt: "start",
          personal: comparePersonalRuns(suite, baseline, candidateRun),
        },
      }
    await updateImprovement(objective.id, (v) => {
      v.status = "ready"
      v.personalEvaluation!.baseline = baseline
      v.candidates = [candidate]
    })
    await pool.query("UPDATE objectives SET status='achieved' WHERE id=$1", [
      objective.id,
    ])
    return { objective, improvement, candidate }
  }
  const { appendManualCases } = await import("@/lib/evolution/personal-evaluation")
  const scoped = await startManualImprovement(
    owner,
    agent,
    manualId,
    "Verify specific report outcomes",
    randomUUID()
  )
  const specific = [
    {
      id: "manual-development",
      family: "manual" as const,
      split: "development" as const,
      prompt: 'Manual evaluation inputs: [{"id":"A","unit":12,"quantity":3}]',
      checks: [
        {
          name: "specific totals",
          file: "manual-report.json",
          format: "json" as const,
          path: ["totals"],
          equals: [{ id: "A", total: 36 }],
          required: true,
        },
      ],
    },
    {
      id: "manual-holdout",
      family: "manual" as const,
      split: "holdout" as const,
      prompt: 'Manual evaluation inputs: [{"id":"B","unit":19,"quantity":4}]',
      checks: [
        {
          name: "specific totals",
          file: "manual-report.json",
          format: "json" as const,
          path: ["totals"],
          equals: [{ id: "B", total: 76 }],
          required: true,
        },
      ],
    },
  ]
  const suite1 = await appendManualCases(scoped.id, owner, specific, "initial")
  assert.equal(suite1.cases.length, 8)
  assert.equal(
    (await appendManualCases(scoped.id, owner, specific, "initial")).id,
    suite1.id
  )
  const suite2 = await appendManualCases(scoped.id, owner, specific, "owner-revised")
  assert.notEqual(suite2.id, suite1.id)
  assert.equal(suite2.cases.length, 8)
  await assert.rejects(appendManualCases(scoped.id, "other", specific, "wrong-owner"), {
    status: 404,
  })
  checks.push(
    "manual-specific development and holdout cases freeze once per request; a new owner request starts a different comparison suite"
  )
  const { setSetting } = await import("@/lib/config")
  await setSetting("provider.custom.baseUrl", "http://127.0.0.1:1/v1")
  await setSetting("provider.custom.apiKey", randomUUID())
  const bounded = await startManualImprovement(
      owner,
      agent,
      manualId,
      "Verify bounded evaluation",
      randomUUID()
    ),
    budgetTask = randomUUID()
  await pool.query(
    "INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,completion_contract,config_snapshot,budget,objective_id,created_at,updated_at) VALUES($1,$2,$3,'improvement',$1,'{}','bounded test','running','{}','{}','{\"maxSteps\":1}',$4,now(),now())",
    [budgetTask, owner, agent, bounded.id]
  )
  await pool.query(
    "INSERT INTO task_model_attempts(task_id,segment_no,decision_no,attempt_no,model,status,price_snapshot,cost_micros,started_at,finished_at) VALUES($1,1,1,1,'custom/local','succeeded','{\"kind\":\"local\"}',0,now(),now())",
    [budgetTask]
  )
  const { db } = await import("@/db"),
    { objectives } = await import("@/db/schema"),
    { eq } = await import("drizzle-orm"),
    { LabBudgetError } = await import("@/lib/evolution/meter")
  await assert.rejects(
    (await import("@/lib/evolution/manual-evolution")).runManualRound({
      improvement: (await readImprovement(bounded.id))!,
      roundNo: 1,
      taskId: budgetTask,
      spec: "custom/local",
      objective: async () =>
        (await db.select().from(objectives).where(eq(objectives.id, bounded.id)))[0],
      cancelled: async () => false,
      log: () => {},
    }),
    (error) => error instanceof LabBudgetError && error.end === "steps"
  )
  assert.equal(
    Number(
      (
        await pool.query("SELECT count(*) FROM task_model_attempts WHERE task_id=$1", [
          budgetTask,
        ])
      ).rows[0].count
    ),
    1
  )
  assert(
    !(
      await readdir(
        path.join(process.env.EVOLUTION_DIR!, "context-v1", budgetTask, "reviewer"),
        { recursive: true }
      )
    ).some((file) => file.endsWith(".started"))
  )
  await pool.query("UPDATE tasks SET status='cancelled' WHERE id=$1", [budgetTask])
  checks.push(
    "configured step budget stops before the model request with no new attempt or unknown journal marker"
  )
  const first = await ready(randomUUID())
  await adoptImprovement(owner, first.objective.id, first.objective.id)
  await adoptImprovement(owner, first.objective.id, first.objective.id)
  const current = (await listManuals(owner))[0]
  assert.equal(current.revision, 2)
  assert(current.body.includes("Verify totals"))
  assert.equal((await manualHistory(owner, manualId)).length, 2)
  const rollback = await rollbackManual(owner, manualId, 1, 2)
  assert.equal(rollback.revision, 3)
  assert.equal(rollback.body, manual.body)
  assert.equal(rollback.enabled, true)
  assert.deepEqual(rollback.parameters, [])
  assert.equal((await manualHistory(owner, manualId)).length, 3)
  await assert.rejects(rollbackManual(owner, manualId, 1, 2), { status: 409 })
  await (
    await import("@/lib/evolution/improvements")
  ).reviseImprovement(owner, first.objective.id, "Also keep source citations")
  const revised = (await readImprovement(first.objective.id))!
  assert(revised.manualRevision!.request.includes("Also keep source citations"))
  assert.equal(revised.manualRevision!.base.revision, 3)
  await assert.rejects(adoptImprovement(owner, first.objective.id, first.objective.id), {
    status: 409,
  })

  const stale = await ready(randomUUID())
  await pool.query(
    "UPDATE settings SET value=jsonb_set(value::jsonb,'{body}',$2::jsonb)::text WHERE key=$1",
    [`manual.${manualId}`, JSON.stringify("Owner changed the manual")]
  )
  await assert.rejects(adoptManualImprovement(stale.improvement, stale.candidate), {
    status: 409,
  })
  await pool.query("UPDATE settings SET value=$2 WHERE key=$1", [
    `manual.${manualId}`,
    JSON.stringify(rollback),
  ])
  const automatic = await ready(randomUUID(), true)
  await Promise.all([dispatchAutoAdoption(), dispatchAutoAdoption()])
  assert.equal((await readImprovement(automatic.objective.id))?.status, "adopted")
  assert.equal(
    (await pool.query("SELECT id FROM agent_versions WHERE status='active'")).rows[0].id,
    "base"
  )
  assert.equal((await pool.query("SELECT count(*)::int n FROM deployments")).rows[0].n, 0)
  assert.equal(
    (
      await pool.query("SELECT count(*)::int n FROM tasks WHERE id=ANY($1)", [
        failedTasks,
      ])
    ).rows[0].n,
    2
  )
  checks.push(
    "manual apply and automatic apply use no code deployment; historical rollback appends a revision; concurrent owner edits and stale rollback are rejected"
  )
  await writeFile(
    path.join(directory, "result.json"),
    JSON.stringify(
      {
        passed: true,
        database,
        checks,
        issueId: issue.id,
        improvementId: first.objective.id,
        manualId,
        history: await manualHistory(owner, manualId),
      },
      null,
      2
    )
  )
  await closeDurableClient()
  await pool.end()
  passed = true
  console.log(JSON.stringify({ passed, checks, directory }, null, 2))
} finally {
  if (passed) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`)
  await admin.end()
}
