import net from "node:net";
import type { CheckResult, DomainCheckConfig, Status } from "../types.js";

const TLD_WHOIS_SERVERS: Record<string, string> = {
  com: "whois.verisign-grs.com",
  net: "whois.verisign-grs.com",
  org: "whois.pir.org",
  cn: "whois.cnnic.cn",
  io: "whois.nic.io",
  dev: "whois.nic.google",
  app: "whois.nic.google",
  ai: "whois.nic.ai",
  me: "whois.nic.me",
  xyz: "whois.nic.xyz",
  top: "whois.nic.top",
  cc: "ccwhois.verisign-grs.com",
  co: "whois.registry.co",
  sh: "whois.nic.sh",
  gg: "whois.gg",
  im: "whois.nic.im",
  info: "whois.nic.info",
  biz: "whois.nic.biz",
  tech: "whois.nic.tech",
  site: "whois.nic.site",
  cloud: "whois.nic.cloud",
};

export interface DomainLookupResult {
  expiresAt: Date;
  registrar?: string;
  source: "RDAP" | "WHOIS";
}

function formatDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseWhoisExpiryDate(raw: string): { expiresAt: Date | null; registrar?: string } {
  const expiryPatterns = [
    /Registry Expiry Date:\s*(.+)/i,
    /Expiration Time:\s*(.+)/i,
    /Registrar Registration Expiration Date:\s*(.+)/i,
    /Expiry Date:\s*(.+)/i,
    /Expiration Date:\s*(.+)/i,
    /Paid-till:\s*(.+)/i,
    /Renewal Date:\s*(.+)/i,
    /expires:\s*(.+)/i,
  ];

  let expiresAt: Date | null = null;
  for (const regex of expiryPatterns) {
    const match = raw.match(regex);
    if (match && match[1]) {
      const candidate = match[1].trim().replace(/\s*\(.*?\)\s*$/, "");
      // Normalize "2027-05-10 12:00:00" -> ISO friendly
      const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/.test(candidate)
        ? candidate.replace(" ", "T") + "Z"
        : candidate;
      const parsed = new Date(normalized);
      if (!Number.isNaN(parsed.getTime())) {
        expiresAt = parsed;
        break;
      }
    }
  }

  let registrar: string | undefined;
  const regMatch =
    raw.match(/Registrar:\s*(.+)/i) ||
    raw.match(/Sponsoring Registrar:\s*(.+)/i);
  if (regMatch && regMatch[1]) {
    registrar = regMatch[1].trim();
  }

  return { expiresAt, registrar };
}

async function queryRDAP(domain: string, timeoutMs: number): Promise<DomainLookupResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: {
        Accept: "application/rdap+json, application/json",
        "User-Agent": "dengta-cli/0.1.0",
      },
      redirect: "follow",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      events?: Array<{ eventAction?: string; eventDate?: string }>;
      entities?: Array<{
        roles?: string[];
        vcardArray?: unknown[];
      }>;
    };

    const expEvent = (json.events ?? []).find((e) =>
      String(e.eventAction ?? "").toLowerCase().includes("expiration")
    );
    if (!expEvent?.eventDate) return null;

    const expiresAt = new Date(expEvent.eventDate);
    if (Number.isNaN(expiresAt.getTime())) return null;

    let registrar: string | undefined;
    const regEntity = (json.entities ?? []).find((e) =>
      (e.roles ?? []).includes("registrar")
    );
    if (regEntity?.vcardArray && Array.isArray(regEntity.vcardArray[1])) {
      for (const entry of regEntity.vcardArray[1] as unknown[]) {
        if (Array.isArray(entry) && entry[0] === "fn" && typeof entry[3] === "string") {
          registrar = entry[3];
          break;
        }
      }
    }

    return { expiresAt, registrar, source: "RDAP" };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function queryWhoisRaw(server: string, query: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    const socket = net.createConnection({ host: server, port: 43 }, () => {
      socket.write(`${query}\r\n`);
    });
    socket.setEncoding("utf8");
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error(`WHOIS 查询超时 (${server})`));
    });
    socket.on("data", (chunk: string) => {
      buffer += chunk;
    });
    socket.on("end", () => resolve(buffer));
    socket.on("error", (err) => reject(err));
  });
}

async function queryWhois(
  domain: string,
  timeoutMs: number,
  explicitServer?: string
): Promise<DomainLookupResult | null> {
  const parts = domain.toLowerCase().split(".");
  const tld = parts[parts.length - 1] ?? "";
  let server = explicitServer ?? TLD_WHOIS_SERVERS[tld];

  if (!server) {
    const iana = await queryWhoisRaw("whois.iana.org", domain, timeoutMs);
    const refer = iana.match(/refer:\s*(\S+)/i);
    if (refer && refer[1]) {
      server = refer[1].trim();
    }
  }
  if (!server) return null;

  const raw = await queryWhoisRaw(server, domain, timeoutMs);
  const parsed = parseWhoisExpiryDate(raw);
  if (parsed.expiresAt) {
    return {
      expiresAt: parsed.expiresAt,
      registrar: parsed.registrar,
      source: "WHOIS",
    };
  }
  return null;
}

export async function checkDomain(
  cfg: DomainCheckConfig,
  defaultWarnDays: number,
  defaultCritDays: number,
  defaultTimeoutMs: number
): Promise<CheckResult> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const domain = cfg.domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  const name = cfg.name ?? domain;
  const warnDays = cfg.warn_days ?? Math.max(defaultWarnDays, 30);
  const critDays = cfg.crit_days ?? defaultCritDays;
  const timeoutMs = cfg.timeout_ms ?? defaultTimeoutMs;
  const id = `domain:${domain}`;

  try {
    let lookup: DomainLookupResult | null = null;
    if (!cfg.whois_server) {
      lookup = await queryRDAP(domain, Math.min(timeoutMs, 6000));
    }
    if (!lookup) {
      lookup = await queryWhois(domain, timeoutMs, cfg.whois_server);
    }

    if (!lookup) {
      throw new Error("RDAP 与 WHOIS 均未返回到期时间（可尝试配置 whois_server）");
    }

    const daysLeft = Math.floor(
      (lookup.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );

    let status: Status = "ok";
    if (daysLeft <= critDays || daysLeft < 0) {
      status = "crit";
    } else if (daysLeft <= warnDays) {
      status = "warn";
    }

    const metric = daysLeft < 0 ? `已过期 ${Math.abs(daysLeft)} 天` : `剩 ${daysLeft} 天`;
    const ratio = Math.max(0, Math.min(1, daysLeft / 365));

    return {
      id,
      category: "domain",
      name,
      target: domain,
      status,
      metric,
      summary: `${formatDateYMD(lookup.expiresAt)} 到期${lookup.registrar ? ` · ${lookup.registrar}` : ""}`,
      ratio,
      details: {
        域名: domain,
        到期日期: formatDateYMD(lookup.expiresAt),
        剩余天数: `${daysLeft} 天`,
        注册商: lookup.registrar ?? "未知",
        查询协议: lookup.source,
        预警阈值: `< ${warnDays} 天`,
        检查耗时: `${Date.now() - start} ms`,
      },
      durationMs: Date.now() - start,
      checkedAt,
      urgency:
        status === "crit"
          ? 10 + Math.max(0, daysLeft)
          : status === "warn"
          ? 100 + daysLeft
          : 500 + daysLeft,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      id,
      category: "domain",
      name,
      target: domain,
      status: "error",
      metric: "查询失败",
      summary: msg,
      details: {
        域名: domain,
        错误信息: msg,
        检查耗时: `${Date.now() - start} ms`,
      },
      durationMs: Date.now() - start,
      checkedAt,
      urgency: 20,
      error: msg,
    };
  }
}
