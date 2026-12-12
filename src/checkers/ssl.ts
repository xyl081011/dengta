import tls from "node:tls";
import type { CheckResult, SSLCheckConfig, Status } from "../types.js";

function formatDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function checkSSL(
  cfg: SSLCheckConfig,
  defaultWarnDays: number,
  defaultCritDays: number,
  defaultTimeoutMs: number
): Promise<CheckResult> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const port = cfg.port ?? 443;
  const host = cfg.host.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const name = cfg.name ?? host;
  const warnDays = cfg.warn_days ?? defaultWarnDays;
  const critDays = cfg.crit_days ?? defaultCritDays;
  const timeoutMs = cfg.timeout_ms ?? defaultTimeoutMs;
  const id = `ssl:${host}:${port}`;

  try {
    const certInfo = await new Promise<{
      validTo: Date;
      validFrom: Date;
      issuer: string;
      subject: string;
      sanCount: number;
      protocol: string;
      authorized: boolean;
      authError?: string;
    }>((resolve, reject) => {
      const socket = tls.connect(
        {
          host,
          port,
          servername: host,
          rejectUnauthorized: false,
        },
        () => {
          try {
            const peer = socket.getPeerCertificate();
            if (!peer || !peer.valid_to) {
              socket.destroy();
              reject(new Error("未能获取到服务器 TLS 证书"));
              return;
            }
            const validTo = new Date(peer.valid_to);
            const validFrom = new Date(peer.valid_from);
            const firstStr = (v?: string | string[]): string | undefined =>
              Array.isArray(v) ? v[0] : v;
            const issuer =
              firstStr(peer.issuer?.O) ||
              firstStr(peer.issuer?.CN) ||
              "未知颁发机构";
            const subject = firstStr(peer.subject?.CN) || host;
            const sanRaw = peer.subjectaltname || "";
            const sanCount = sanRaw ? sanRaw.split(",").length : 0;
            const protocol = socket.getProtocol() || "TLS";
            const authorized = socket.authorized;
            const authError = socket.authorizationError
              ? String(socket.authorizationError)
              : undefined;
            socket.end();
            resolve({
              validTo,
              validFrom,
              issuer,
              subject,
              sanCount,
              protocol,
              authorized,
              authError,
            });
          } catch (e) {
            socket.destroy();
            reject(e);
          }
        }
      );

      socket.setTimeout(timeoutMs, () => {
        socket.destroy();
        reject(new Error(`TLS 连接超时 (${timeoutMs}ms)`));
      });

      socket.on("error", (err) => {
        reject(err);
      });
    });

    const daysLeft = Math.floor(
      (certInfo.validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );
    const totalValidityDays = Math.max(
      1,
      Math.round(
        (certInfo.validTo.getTime() - certInfo.validFrom.getTime()) /
          (1000 * 60 * 60 * 24)
      )
    );

    let status: Status = "ok";
    if (daysLeft <= critDays || daysLeft < 0) {
      status = "crit";
    } else if (daysLeft <= warnDays) {
      status = "warn";
    }

    const metric = daysLeft < 0 ? `已过期 ${Math.abs(daysLeft)} 天` : `剩 ${daysLeft} 天`;
    const ratio = Math.max(0, Math.min(1, daysLeft / Math.min(totalValidityDays, 90)));

    const details: Record<string, string> = {
      主机: `${host}:${port}`,
      到期日期: formatDateYMD(certInfo.validTo),
      生效日期: formatDateYMD(certInfo.validFrom),
      剩余天数: `${daysLeft} 天`,
      颁发机构: certInfo.issuer,
      主体CN: certInfo.subject,
      覆盖域名数: `${certInfo.sanCount} 个 SAN`,
      协议版本: certInfo.protocol,
      链校验: certInfo.authorized ? "通过" : `警告 (${certInfo.authError ?? "不可信"})`,
      检查耗时: `${Date.now() - start} ms`,
    };

    return {
      id,
      category: "ssl",
      name,
      target: `${host}:${port}`,
      status,
      metric,
      summary: `${formatDateYMD(certInfo.validTo)} 到期 · ${certInfo.issuer}`,
      ratio,
      details,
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
      category: "ssl",
      name,
      target: `${host}:${port}`,
      status: "error",
      metric: "检测失败",
      summary: msg,
      details: {
        主机: `${host}:${port}`,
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
