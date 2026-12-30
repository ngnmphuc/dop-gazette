// Zero-dependency Cloudflare R2 S3-compatible PDF archiver using AWS Signature Version 4 (AWS4-HMAC-SHA256).
// Never commits binary PDFs to Git; stores verified PDFs in R2 and persists r2Key/r2Url metadata in screenplays.json.
import crypto from "node:crypto";

export const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50 MB hard cap
const PDF_MAGIC = Buffer.from("%PDF-", "ascii");
const DEFAULT_UA = "Mozilla/5.0 (compatible; DoPGazette/1.0; +https://ngnmphuc.github.io/dop-gazette/)";

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key, data) {
  return crypto.createHmac("sha256", key).update(data).digest();
}

export function slugifyKeyPart(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function getR2Config(env = process.env) {
  const accountId = String(env.R2_ACCOUNT_ID || "").trim();
  const accessKeyId = String(env.R2_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY || "").trim();
  const bucketName = String(env.R2_BUCKET_NAME || "").trim();
  const publicBaseUrl = String(env.R2_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  const keyPrefix = String(env.R2_KEY_PREFIX || "screenplays").trim().replace(/^\/+|\/+$/g, "") || "screenplays";
  const archiveLimit = Math.max(0, Number(env.R2_ARCHIVE_LIMIT || 25) || 25);

  const missing = [];
  if (!accountId) missing.push("R2_ACCOUNT_ID");
  if (!accessKeyId) missing.push("R2_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("R2_SECRET_ACCESS_KEY");
  if (!bucketName) missing.push("R2_BUCKET_NAME");
  if (!publicBaseUrl) missing.push("R2_PUBLIC_BASE_URL");

  return {
    configured: missing.length === 0,
    missing,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl,
    keyPrefix,
    archiveLimit,
    endpointHost: accountId ? `${accountId}.r2.cloudflarestorage.com` : "",
  };
}

/**
 * Clean object key layout:
 * - Films:     <prefix>/films/<YYYY>/<YYYY>-<slugified-title>[-<draft-slug>].pdf
 * - TV Series: <prefix>/series/<YYYY>/<YYYY>-<slugified-title>[-<episode-slug>][-<draft-slug>].pdf
 */
export function buildR2ObjectKey(item, prefix = "screenplays") {
  const cleanPrefix = String(prefix || "screenplays").replace(/^\/+|\/+$/g, "") || "screenplays";
  const isTv = item.mediaType === "series";
  const bucketDir = isTv ? "series" : "films";
  const yearStr = item.year ? String(item.year) : "undated";
  const titleSlug = slugifyKeyPart(item.title || item.id || "untitled") || "untitled";
  const parts = [yearStr, titleSlug];
  if (isTv && item.episodeLabel) {
    const epSlug = slugifyKeyPart(item.episodeLabel);
    if (epSlug) parts.push(epSlug);
  }
  if (item.draftInfo) {
    const draftSlug = slugifyKeyPart(item.draftInfo);
    if (draftSlug && !parts.includes(draftSlug)) parts.push(draftSlug);
  }
  const filename = `${parts.join("-")}.pdf`;
  return {
    key: `${cleanPrefix}/${bucketDir}/${yearStr}/${filename}`,
    filename,
  };
}

function encodeRfc3986Path(pathStr) {
  return String(pathStr || "")
    .split("/")
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()))
    .join("/");
}

/**
 * Generate deterministic AWS Signature Version 4 (AWS4-HMAC-SHA256) headers for Cloudflare R2 S3 PUT.
 */
export function signAwsV4Put({
  accountId,
  accessKeyId,
  secretAccessKey,
  bucketName,
  objectKey,
  payloadBuffer,
  filename,
  nowDate = new Date(),
}) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = "auto";
  const service = "s3";

  const isoFull = nowDate.toISOString().replace(/[:-]|\.\d{3}/g, ""); // YYYYMMDDTHHMMSSZ
  const dateStamp = isoFull.slice(0, 8); // YYYYMMDD
  const payloadHash = sha256Hex(payloadBuffer);
  const safeFilename = String(filename || "screenplay.pdf").replace(/["\\\r\n]/g, "");

  const canonicalUri = `/${encodeRfc3986Path(bucketName)}/${encodeRfc3986Path(objectKey)}`;
  const canonicalQuerystring = "";

  const headersToSign = {
    "cache-control": "public, max-age=31536000, immutable",
    "content-disposition": `inline; filename="${safeFilename}"`,
    "content-type": "application/pdf",
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": isoFull,
  };

  const sortedKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersToSign[k]}\n`).join("");
  const signedHeaders = sortedKeys.join(";");

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuerystring,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    isoFull,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: `https://${host}${canonicalUri}`,
    payloadHash,
    headers: {
      Host: host,
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safeFilename}"`,
      "Cache-Control": "public, max-age=31536000, immutable",
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": isoFull,
      Authorization: authorization,
    },
  };
}

function isLoginWalledUrl(item, url) {
  if (item.accessType === "login-required") return true;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host === "thescriptlab.com" || host.endsWith(".thescriptlab.com")) return true;
    if ((host === "8flix.com" || host.endsWith(".8flix.com")) && !/\.pdf$/i.test(u.pathname)) return true;
    return false;
  } catch {
    return true;
  }
}

export async function archivePdfToR2(item, cfg, { fetchImpl = fetch, timeoutMs = 20000, nowDate = new Date() } = {}) {
  const sourcePdfUrl = item.originalPdfUrl || (item.linkType === "pdf" ? item.primaryUrl : "");
  if (!sourcePdfUrl) return { status: "skipped", reason: "no-direct-pdf-url" };
  if (item.r2Key && item.r2Url) return { status: "existing", reason: "already-archived" };
  if (isLoginWalledUrl(item, sourcePdfUrl)) return { status: "skipped", reason: "login-walled" };

  // Download PDF with streaming size check (<= 50 MB)
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let buf;
  try {
    const res = await fetchImpl(sourcePdfUrl, {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": DEFAULT_UA, Accept: "application/pdf,*/*;q=0.8" },
      signal: ctrl.signal,
    });
    if (!res.ok) return { status: "failed", reason: `download-http-${res.status}` };
    const declaredLen = Number(res.headers?.get?.("content-length") || 0);
    if (declaredLen > MAX_PDF_BYTES) {
      if (res.body && typeof res.body.cancel === "function") {
        try { await res.body.cancel(); } catch {}
      }
      return { status: "rejected", reason: `exceeds-50mb (${declaredLen})` };
    }
    const ab = await res.arrayBuffer();
    buf = Buffer.from(ab);
  } catch (err) {
    return { status: "failed", reason: `download-error:${err?.message || "unknown"}` };
  } finally {
    clearTimeout(timer);
  }

  if (buf.length > MAX_PDF_BYTES) {
    return { status: "rejected", reason: `exceeds-50mb (${buf.length})` };
  }
  if (buf.length < 5 || !buf.subarray(0, 5).equals(PDF_MAGIC)) {
    return { status: "rejected", reason: "invalid-pdf-magic" };
  }

  const { key, filename } = buildR2ObjectKey(item, cfg.keyPrefix);
  const signed = signAwsV4Put({
    accountId: cfg.accountId,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    bucketName: cfg.bucketName,
    objectKey: key,
    payloadBuffer: buf,
    filename,
    nowDate,
  });

  const putCtrl = new AbortController();
  const putTimer = setTimeout(() => putCtrl.abort(), timeoutMs);
  try {
    const putRes = await fetchImpl(signed.url, {
      method: "PUT",
      headers: signed.headers,
      body: buf,
      signal: putCtrl.signal,
    });
    if (!putRes.ok) {
      return { status: "failed", reason: `r2-put-http-${putRes.status}` };
    }
  } catch (err) {
    return { status: "failed", reason: `r2-put-error:${err?.message || "unknown"}` };
  } finally {
    clearTimeout(putTimer);
  }

  return {
    status: "uploaded",
    r2Key: key,
    r2Url: `${cfg.publicBaseUrl}/${key}`,
    r2ArchivedAt: nowDate.toISOString(),
    r2Bytes: buf.length,
    r2Sha256: signed.payloadHash,
  };
}

export async function archiveScreenplaysToR2(
  items,
  { env = process.env, archiveLimit, fetchImpl = fetch, timeoutMs = 20000, nowDate = new Date(), logger = console.log } = {}
) {
  const cfg = getR2Config(env);
  if (!cfg.configured) {
    logger(`[r2-archive] Skipping Cloudflare R2 archival (missing env: ${cfg.missing.join(", ")}). Keeping verified originalPdfUrl links.`);
    return { skipped: true, uploaded: 0, existing: 0, rejected: 0, failed: 0 };
  }

  const limit = archiveLimit != null && Number.isFinite(Number(archiveLimit))
    ? Math.max(0, Number(archiveLimit))
    : cfg.archiveLimit;

  let uploaded = 0;
  let existing = 0;
  let rejected = 0;
  let failed = 0;

  for (const item of items || []) {
    if (item.r2Key && item.r2Url) {
      existing++;
      continue;
    }
    if (uploaded >= limit) break;
    const isDirectLive =
      (item.originalPdfUrl && item.pdfStatus === "live") ||
      (item.linkType === "pdf" && item.primaryUrl && item.pdfStatus !== "expired" && item.pdfStatus !== "blocked");
    if (!isDirectLive) continue;

    const res = await archivePdfToR2(item, cfg, { fetchImpl, timeoutMs, nowDate });
    if (res.status === "uploaded") {
      item.r2Key = res.r2Key;
      item.r2Url = res.r2Url;
      item.r2ArchivedAt = res.r2ArchivedAt;
      item.r2Bytes = res.r2Bytes;
      item.r2Sha256 = res.r2Sha256;
      uploaded++;
    } else if (res.status === "existing") {
      existing++;
    } else if (res.status === "rejected") {
      rejected++;
    } else if (res.status === "failed") {
      failed++;
    }
  }

  logger(`[r2-archive] Done: uploaded=${uploaded} existing=${existing} rejected=${rejected} failed=${failed} (limit=${limit})`);
  return { skipped: false, uploaded, existing, rejected, failed };
}
