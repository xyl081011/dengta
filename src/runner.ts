import type { CheckResult, DengtaConfig, RunSummary } from "./types.js";
import { checkAI } from "./checkers/ai.js";
import { checkSSL } from "./checkers/ssl.js";
import { checkDomain } from "./checkers/domain.js";
import { checkHTTP } from "./checkers/http.js";
import { checkRenewal } from "./checkers/renewal.js";

export interface RunOptions {
  onProgress?: (completed: number, total: number, latest: CheckResult) => void;
}

type CheckTask = () => Promise<CheckResult>;

export function buildTasks(config: DengtaConfig): CheckTask[] {
  const settings = config.settings ?? {};
  const timeoutMs = settings.timeout_ms ?? 10000;
  const warnDays = settings.warn_days ?? 30;
  const critDays = settings.crit_days ?? 7;

  const tasks: CheckTask[] = [];

  for (const item of config.ai ?? []) {
    tasks.push(() => checkAI(item, timeoutMs));
  }
  for (const item of config.ssl ?? []) {
    tasks.push(() => checkSSL(item, warnDays, critDays, timeoutMs));
  }
  for (const item of config.domains ?? []) {
    tasks.push(() => checkDomain(item, warnDays, critDays, timeoutMs));
  }
  for (const item of config.http ?? []) {
    tasks.push(() => checkHTTP(item, timeoutMs));
  }
  for (const item of config.renewals ?? []) {
    tasks.push(async () => checkRenewal(item, warnDays, critDays));
  }

  return tasks;
}

export function summarizeResults(results: CheckResult[], durationMs: number): RunSummary {
  const sorted = [...results].sort((a, b) => a.urgency - b.urgency);
  let ok = 0;
  let warn = 0;
  let crit = 0;
  let error = 0;
  for (const r of sorted) {
    if (r.status === "ok") ok++;
    else if (r.status === "warn") warn++;
    else if (r.status === "crit") crit++;
    else error++;
  }
  return {
    total: sorted.length,
    ok,
    warn,
    crit,
    error,
    checkedAt: new Date().toISOString(),
    durationMs,
    results: sorted,
  };
}

export async function runAllChecks(
  config: DengtaConfig,
  options: RunOptions = {}
): Promise<RunSummary> {
  const start = Date.now();
  const tasks = buildTasks(config);
  const total = tasks.length;
  const concurrency = Math.max(1, config.settings?.concurrency ?? 6);

  if (total === 0) {
    return summarizeResults([], 0);
  }

  const results: CheckResult[] = [];
  let cursor = 0;
  let completed = 0;

  async function worker(): Promise<void> {
    while (cursor < total) {
      const idx = cursor++;
      const task = tasks[idx];
      const result = await task();
      results.push(result);
      completed++;
      options.onProgress?.(completed, total, result);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, total) },
    () => worker()
  );
  await Promise.all(workers);

  return summarizeResults(results, Date.now() - start);
}
