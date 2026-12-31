// Cloudflare R2 S3-compatible PDF archiver using official @aws-sdk/client-s3.
// Prioritizes archiving ALL unarchived FYC screenplays first, then Non-FYC up to archiveLimit.
// Supports --test-r2 healthcheck probe (PutObject -> HeadObject -> DeleteObject) and --fyc-only mode.
import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getAwardPrestigeRank } from "./screenplay-enrich.mjs";

export const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50 MB hard cap
export const DEFAULT_FYC_CEILING = 200;
const PDF_MAGIC = Buffer.from("%PDF-", "ascii");
const PROBE_KEY = "_probe/healthcheck.pdf";
const PROBE_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n", "ascii");
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const FYC_SOURCE_RE =
  /(?:the[- ]?playlist|simplyscripts|deadline|indiewire|variety|no[- ]?film[- ]?school|awardsdaily|gazette[- ]?news[- ]?discovery|go[- ]?into[- ]?the[- ]?story)/i;

const FYC_DOMAINS = [
  "amazonmgmstudiosguilds.com",
  "wbawards.com",
  "universalpicturesawards.com",
  "focusfeaturesguilds.com",
  "sonyclassics.com",
  "netflixawards.com",
  "a24awards.com",
  "neonratedawards.com",
  "disneystudiosawards.com",
  "searchlightpictures.com",
  "paramountguilds.com",
  "deadline.com",
  "theplaylist.net",
  "simplyscripts.com",
  "indiewire.com",
  "variety.com",
  "nofilmschool.com",
  "awardsdaily.com",
  "spc.cimediacloud.com",
];

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hostOf(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isFycDomain(rawUrl) {
  const host = hostOf(rawUrl);
  if (!host) return false;
  if (/(?:awards|guilds)\./i.test(host)) return true;
  return FYC_DOMAINS.some((d) => host === d || host.endsWith("." + d));
}

/**
 * Deterministic FYC classifier: returns true if the item is a studio/seasonal FYC screenplay.
 */
export function isFycScreenplay(item) {
  if (!item || typeof item !== "object") return false;
  if (item.isFyc === true) return true;
  if (/\bfyc\b/i.test(String(item.draftInfo || ""))) return true;
  if (Array.isArray(item.tags) && item.tags.some((t) => /\bfyc\b/i.test(String(t)))) return true;
  if (Array.isArray(item.badges) && item.badges.some((b) => /\bfyc\b/i.test(String(b)))) return true;
  if (item.roundup) return true;
  if (item.sourceRole === "fyc" || item.sourceRole === "seasonal-fyc") return true;
  if (FYC_SOURCE_RE.test(String(item.sourceId || "")) || FYC_SOURCE_RE.test(String(item.sourceName || ""))) {
    return true;
  }
  for (const u of [item.originalPdfUrl, item.primaryUrl, item.sourceUrl]) {
    if (u && isFycDomain(u)) return true;
  }
  return false;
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

/**
 * Normalize R2_ACCOUNT_ID: trim whitespace and strip accidental https://, .r2.cloudflarestorage.com, or path slashes.
 */
export function normalizeAccountId(raw) {
  return String(raw || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\.r2\.cloudflarestorage\.com.*$/i, "")
    .replace(/\/.*$/, "")
    .trim();
}

export function getR2Config(env = process.env) {
  const accountId = normalizeAccountId(env.R2_ACCOUNT_ID);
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

  const endpoint = accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "";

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
    endpoint,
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

export function extractS3ErrorInfo(err) {
  const code = err?.Code || err?.code || err?.name || "UnknownS3Error";
  const httpStatus = err?.$metadata?.httpStatusCode || err?.statusCode || null;
  const message = err?.message || String(err || "Unknown error");
  return { code, httpStatus, message };
}

async function loadS3Sdk(sdkOverride = null) {
  if (sdkOverride) return sdkOverride;
  return import("@aws-sdk/client-s3");
}

export async function createR2Client(cfg, { sdk = null } = {}) {
  const mod = await loadS3Sdk(sdk);
  const client = new mod.S3Client({
    region: "auto",
    endpoint: cfg.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  return { client, sdk: mod };
}

export function isLoginWalledSource(item, url) {
  if (item?.accessType === "login-required") return true;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host === "thescriptlab.com" || host.endsWith(".thescriptlab.com")) return true;
    if (host === "8flix.com" || host.endsWith(".8flix.com")) return true;
    return false;
  } catch {
    return true;
  }
}

export function candidateDirectPdfUrl(item) {
  if (!item) return "";
  if (item.originalPdfUrl && /^https?:\/\//i.test(item.originalPdfUrl)) return item.originalPdfUrl;
  if (item.primaryUrl && /^https?:\/\//i.test(item.primaryUrl)) {
    if (item.linkType === "pdf" || /\.pdf(\?|$)/i.test(item.primaryUrl)) return item.primaryUrl;
  }
  return "";
}

function bestItemPrestigeScore(item) {
  const mediaType = item?.mediaType === "series" ? "series" : "film";
  const all = [
    ...(item?.screenplayAwards || []),
    ...(mediaType === "film" ? item?.bestPictureAwards || [] : item?.bestSeriesAwards || []),
    ...(item?.cinematographyAwards || []),
  ];
  let best = 0;
  for (const a of all) {
    const r = getAwardPrestigeRank(a?.award, mediaType);
    const won = a?.status === "winner" || a?.won === true || a?.won === 1 ? 50 : 0;
    const score = (20 - r) * 100 + won;
    if (score > best) best = score;
  }
  return best;
}

export function compareArchivePriority(a, b) {
  return (
    (Number(b?.year) || 0) - (Number(a?.year) || 0) ||
    bestItemPrestigeScore(b) - bestItemPrestigeScore(a) ||
    String(a?.title || "").localeCompare(String(b?.title || ""), "en")
  );
}

function buildDownloadHeaders(item, pdfUrl) {
  let referer = "";
  if (item?.sourceUrl && /^https?:\/\//i.test(item.sourceUrl)) {
    referer = item.sourceUrl;
  } else {
    try {
      referer = new URL(pdfUrl).origin + "/";
    } catch {}
  }
  const headers = {
    "User-Agent": BROWSER_UA,
    Accept: "application/pdf,application/octet-stream;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };
  if (referer) headers.Referer = referer;
  return headers;
}

/**
 * Real PutObject -> HeadObject -> DeleteObject healthcheck probe under _probe/healthcheck.pdf.
 */
export async function probeR2Connection({ env = process.env, sdk = null, client = null, logger = console.log } = {}) {
  const cfg = getR2Config(env);
  if (!cfg.configured) {
    const msg = `[r2-probe] FAILED: r2Configured=false (missing env: ${cfg.missing.join(", ")})`;
    logger(msg);
    return { ok: false, configured: false, missing: cfg.missing, stage: "config" };
  }

  logger(`[r2-probe] Testing Cloudflare R2: endpoint=${cfg.endpoint} bucket=${cfg.bucketName} key=${PROBE_KEY}`);
  const { client: s3, sdk: mod } = client ? { client, sdk: await loadS3Sdk(sdk) } : await createR2Client(cfg, { sdk });

  let putStatus = null;
  let headStatus = null;
  let deleteStatus = null;

  try {
    const putOut = await s3.send(
      new mod.PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: PROBE_KEY,
        Body: PROBE_PDF,
        ContentType: "application/pdf",
        ContentDisposition: 'inline; filename="healthcheck.pdf"',
        CacheControl: "no-store",
      })
    );
    putStatus = putOut?.$metadata?.httpStatusCode ?? 200;
    logger(`[r2-probe] PutObject OK (HTTP ${putStatus})`);
  } catch (err) {
    const info = extractS3ErrorInfo(err);
    logger(`[r2-probe] PutObject FAILED: code=${info.code} http=${info.httpStatus ?? "n/a"} message=${info.message}`);
    return { ok: false, configured: true, stage: "PutObject", error: info };
  }

  try {
    const headOut = await s3.send(new mod.HeadObjectCommand({ Bucket: cfg.bucketName, Key: PROBE_KEY }));
    headStatus = headOut?.$metadata?.httpStatusCode ?? 200;
    logger(`[r2-probe] HeadObject OK (HTTP ${headStatus}, bytes=${headOut?.ContentLength ?? PROBE_PDF.length})`);
  } catch (err) {
    const info = extractS3ErrorInfo(err);
    logger(`[r2-probe] HeadObject FAILED: code=${info.code} http=${info.httpStatus ?? "n/a"} message=${info.message}`);
    return { ok: false, configured: true, stage: "HeadObject", putStatus, error: info };
  }

  try {
    const delOut = await s3.send(new mod.DeleteObjectCommand({ Bucket: cfg.bucketName, Key: PROBE_KEY }));
    deleteStatus = delOut?.$metadata?.httpStatusCode ?? 204;
    logger(`[r2-probe] DeleteObject OK (HTTP ${deleteStatus})`);
  } catch (err) {
    const info = extractS3ErrorInfo(err);
    logger(`[r2-probe] DeleteObject FAILED: code=${info.code} http=${info.httpStatus ?? "n/a"} message=${info.message}`);
    return { ok: false, configured: true, stage: "DeleteObject", putStatus, headStatus, error: info };
  }

  logger(`[r2-probe] PASS: PutObject(${putStatus}) -> HeadObject(${headStatus}) -> DeleteObject(${deleteStatus})`);
  return { ok: true, configured: true, putStatus, headStatus, deleteStatus, endpoint: cfg.endpoint, bucket: cfg.bucketName };
}

export async function archivePdfToR2(
  item,
  cfg,
  { client, sdk, fetchImpl = fetch, timeoutMs = 25000, nowDate = new Date() } = {}
) {
  const sourcePdfUrl = candidateDirectPdfUrl(item);
  if (!sourcePdfUrl) return { status: "skipped", reason: "no-direct-pdf-url" };
  if (item.r2Key && item.r2Url) return { status: "existing", reason: "already-archived" };
  if (isLoginWalledSource(item, sourcePdfUrl)) return { status: "login-walled", reason: "login-walled-source", url: sourcePdfUrl };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let buf;
  try {
    const res = await fetchImpl(sourcePdfUrl, {
      method: "GET",
      redirect: "follow",
      headers: buildDownloadHeaders(item, sourcePdfUrl),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { status: "download-failed", httpStatus: res.status, reason: `HTTP ${res.status}`, url: sourcePdfUrl };
    }
    const declaredLen = Number(res.headers?.get?.("content-length") || 0);
    if (declaredLen > MAX_PDF_BYTES) {
      if (res.body && typeof res.body.cancel === "function") {
        try { await res.body.cancel(); } catch {}
      }
      return { status: "not-pdf", reason: `exceeds-50mb (${declaredLen} bytes)`, url: sourcePdfUrl };
    }
    const ab = await res.arrayBuffer();
    buf = Buffer.from(ab);
  } catch (err) {
    return { status: "download-failed", httpStatus: null, reason: err?.message || "network-error", url: sourcePdfUrl };
  } finally {
    clearTimeout(timer);
  }

  if (buf.length > MAX_PDF_BYTES) {
    return { status: "not-pdf", reason: `exceeds-50mb (${buf.length} bytes)`, url: sourcePdfUrl };
  }
  if (buf.length < 5 || !buf.subarray(0, 5).equals(PDF_MAGIC)) {
    return { status: "not-pdf", reason: "missing-%PDF-magic-bytes", url: sourcePdfUrl };
  }

  const { key, filename } = buildR2ObjectKey(item, cfg.keyPrefix);
  const safeFilename = String(filename || "screenplay.pdf").replace(/["\\\r\n]/g, "");
  const sha256 = sha256Hex(buf);

  try {
    await client.send(
      new sdk.PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: key,
        Body: buf,
        ContentType: "application/pdf",
        ContentDisposition: `inline; filename="${safeFilename}"`,
        CacheControl: "public, max-age=31536000, immutable",
      })
    );
  } catch (err) {
    const info = extractS3ErrorInfo(err);
    return {
      status: "r2-put-failed",
      key,
      code: info.code,
      httpStatus: info.httpStatus,
      reason: info.message,
      url: sourcePdfUrl,
    };
  }

  return {
    status: "uploaded",
    r2Key: key,
    r2Url: `${cfg.publicBaseUrl}/${key}`,
    r2ArchivedAt: nowDate.toISOString(),
    r2Bytes: buf.length,
    r2Sha256: sha256,
  };
}

export function formatR2Summary(summary) {
  const fycTotal = summary.fyc.alreadyOnR2 + summary.fyc.eligible;
  const fycArchived = summary.fyc.alreadyOnR2 + summary.fyc.uploaded;
  const lines = [
    "=== Cloudflare R2 Archival Summary ===",
    `  r2Configured       : ${summary.r2Configured}${summary.missingEnv.length ? ` (missing: ${summary.missingEnv.join(", ")})` : ""}${summary.fycOnly ? " [fyc-only]" : ""}`,
    `  FYC                : eligible=${summary.fyc.eligible} | alreadyOnR2=${summary.fyc.alreadyOnR2} | uploaded=${summary.fyc.uploaded} | failed=${summary.fyc.failed}`,
    `  Non-FYC            : eligible=${summary.nonFyc.eligible} | alreadyOnR2=${summary.nonFyc.alreadyOnR2} | uploaded=${summary.nonFyc.uploaded} | skippedByLimit=${summary.nonFyc.skippedByLimit} | failed=${summary.nonFyc.failed}`,
    `  skippedLoginWalled : ${summary.skippedLoginWalled}`,
    `  FYC R2 coverage    : ${fycArchived} / ${fycTotal} archived`,
  ];
  if (summary.fyc.failureSamples.length) {
    lines.push("  FYC failureSamples:");
    for (const s of summary.fyc.failureSamples) {
      lines.push(`    - [${s.kind}] ${s.reason} · ${s.url}`);
    }
  }
  if (summary.downloadFailureSamples.length) {
    lines.push("  downloadFailureSamples:");
    for (const s of summary.downloadFailureSamples) {
      lines.push(`    - [${s.httpStatus ?? "ERR"}] ${s.reason} · ${s.url}`);
    }
  }
  if (summary.notPdfSamples.length) {
    lines.push("  notPdfSamples:");
    for (const s of summary.notPdfSamples) {
      lines.push(`    - ${s.reason} · ${s.url}`);
    }
  }
  if (summary.r2PutFailureSamples.length) {
    lines.push("  r2PutFailureSamples:");
    for (const s of summary.r2PutFailureSamples) {
      lines.push(`    - [${s.code}${s.httpStatus ? ` / HTTP ${s.httpStatus}` : ""}] ${s.reason} · key=${s.key}`);
    }
  }
  return lines.join("\n");
}

function makeBucketStats() {
  return { eligible: 0, alreadyOnR2: 0, uploaded: 0, skippedByLimit: 0, failed: 0, failureSamples: [] };
}

async function runQueueWithPacing(queue, worker, { concurrency = 3, perHostDelayMs = 150, maxUploads = Infinity } = {}) {
  let cursor = 0;
  let uploadedCount = 0;
  let slots = Math.floor(maxUploads);
  const nextHostTime = new Map();
  const workers = Math.max(1, Math.min(concurrency, queue.length || 1));

  async function next() {
    while (cursor < queue.length && slots > 0) {
      // A pending upload counts against the cap until it fails.
      slots--;
      const item = queue[cursor++];
      const host = hostOf(candidateDirectPdfUrl(item));
      if (perHostDelayMs > 0 && host) {
        // Reserve a distinct start time before yielding to other workers on this host.
        const now = Date.now();
        const start = Math.max(now, nextHostTime.get(host) || 0);
        nextHostTime.set(host, start + perHostDelayMs);
        const wait = start - now;
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
      const didUpload = await worker(item);
      if (didUpload) uploadedCount++;
      else slots++;
    }
  }

  await Promise.all(Array.from({ length: workers }, () => next()));
  return { processed: cursor, uploaded: uploadedCount };
}

export async function archiveScreenplaysToR2(
  items,
  {
    env = process.env,
    archiveLimit,
    fycCeiling = DEFAULT_FYC_CEILING,
    fycOnly = false,
    concurrency = 3,
    perHostDelayMs = 150,
    fetchImpl = fetch,
    sdk = null,
    client = null,
    timeoutMs = 25000,
    nowDate = new Date(),
    logger = console.log,
  } = {}
) {
  const cfg = getR2Config(env);
  const summary = {
    r2Configured: cfg.configured,
    missingEnv: cfg.missing,
    skipped: !cfg.configured,
    fycOnly: Boolean(fycOnly),
    fyc: makeBucketStats(),
    nonFyc: makeBucketStats(),
    eligible: 0,
    alreadyArchived: 0,
    existing: 0,
    uploaded: 0,
    skippedLoginWalled: 0,
    downloadFailed: 0,
    notPdfRejected: 0,
    rejected: 0,
    r2PutFailed: 0,
    failed: 0,
    downloadFailureSamples: [],
    notPdfSamples: [],
    r2PutFailureSamples: [],
  };

  const fycQueue = [];
  const nonFycQueue = [];

  for (const item of items || []) {
    const fyc = isFycScreenplay(item);
    item.isFyc = fyc;
    const bucket = fyc ? summary.fyc : summary.nonFyc;

    if (item.r2Key && item.r2Url) {
      bucket.alreadyOnR2++;
      summary.alreadyArchived++;
      summary.existing++;
      continue;
    }
    const url = candidateDirectPdfUrl(item);
    if (!url) continue;
    const st = String(item.originalStatus || item.pdfStatus || item.status || "").toLowerCase();
    if (st === "expired" || st === "blocked" || st === "non-pdf") continue;
    if (isLoginWalledSource(item, url)) {
      summary.skippedLoginWalled++;
      continue;
    }
    bucket.eligible++;
    summary.eligible++;
    if (fyc) fycQueue.push(item);
    else nonFycQueue.push(item);
  }

  fycQueue.sort(compareArchivePriority);
  nonFycQueue.sort(compareArchivePriority);

  if (!cfg.configured) {
    logger(formatR2Summary(summary));
    return summary;
  }

  const nonFycLimit =
    archiveLimit != null && Number.isFinite(Number(archiveLimit))
      ? Math.max(0, Number(archiveLimit))
      : cfg.archiveLimit;

  let s3Client = client;
  let s3Sdk = sdk;
  try {
    const created = s3Client
      ? { client: s3Client, sdk: await loadS3Sdk(s3Sdk) }
      : await createR2Client(cfg, { sdk: s3Sdk });
    s3Client = created.client;
    s3Sdk = created.sdk;
  } catch (err) {
    const info = extractS3ErrorInfo(err);
    summary.r2PutFailed++;
    summary.failed++;
    summary.r2PutFailureSamples.push({ code: info.code, httpStatus: info.httpStatus, reason: info.message, key: "(client-init)" });
    logger(formatR2Summary(summary));
    return summary;
  }

  const processOne = async (item, bucket) => {
    const res = await archivePdfToR2(item, cfg, { client: s3Client, sdk: s3Sdk, fetchImpl, timeoutMs, nowDate });
    if (res.status === "uploaded") {
      item.r2Key = res.r2Key;
      item.r2Url = res.r2Url;
      item.r2ArchivedAt = res.r2ArchivedAt;
      item.r2Bytes = res.r2Bytes;
      item.r2Sha256 = res.r2Sha256;
      bucket.uploaded++;
      summary.uploaded++;
      return true;
    }
    if (res.status === "download-failed") {
      bucket.failed++;
      summary.downloadFailed++;
      summary.failed++;
      if (bucket.failureSamples.length < 5) bucket.failureSamples.push({ kind: `HTTP ${res.httpStatus ?? "ERR"}`, reason: res.reason, url: res.url });
      if (summary.downloadFailureSamples.length < 5) {
        summary.downloadFailureSamples.push({ httpStatus: res.httpStatus, reason: res.reason, url: res.url });
      }
    } else if (res.status === "not-pdf") {
      bucket.failed++;
      summary.notPdfRejected++;
      summary.rejected++;
      if (bucket.failureSamples.length < 5) bucket.failureSamples.push({ kind: "not-pdf", reason: res.reason, url: res.url });
      if (summary.notPdfSamples.length < 5) {
        summary.notPdfSamples.push({ reason: res.reason, url: res.url });
      }
    } else if (res.status === "r2-put-failed") {
      bucket.failed++;
      summary.r2PutFailed++;
      summary.failed++;
      if (bucket.failureSamples.length < 5) bucket.failureSamples.push({ kind: res.code, reason: res.reason, url: res.url });
      if (summary.r2PutFailureSamples.length < 5) {
        summary.r2PutFailureSamples.push({ code: res.code, httpStatus: res.httpStatus, reason: res.reason, key: res.key });
      }
    }
    return false;
  };

  // 1. Priority Queue: ALL unarchived FYC PDFs first (up to generous safety ceiling, ignoring non-FYC archiveLimit)
  if (fycQueue.length) {
    const fycCap = Math.max(0, Number(fycCeiling) || DEFAULT_FYC_CEILING);
    const fycRes = await runQueueWithPacing(fycQueue, (item) => processOne(item, summary.fyc), {
      concurrency,
      perHostDelayMs,
      maxUploads: fycCap,
    });
    summary.fyc.skippedByLimit = Math.max(0, fycQueue.length - fycRes.processed);
  }

  // 2. Secondary Queue: Non-FYC PDFs only after FYC finishes, capped at archiveLimit (or skipped in --fyc-only mode)
  if (fycOnly) {
    summary.nonFyc.skippedByLimit = nonFycQueue.length;
  } else if (nonFycQueue.length) {
    if (nonFycLimit <= 0) {
      summary.nonFyc.skippedByLimit = nonFycQueue.length;
    } else {
      const nonFycRes = await runQueueWithPacing(nonFycQueue, (item) => processOne(item, summary.nonFyc), {
        concurrency,
        perHostDelayMs,
        maxUploads: nonFycLimit,
      });
      summary.nonFyc.skippedByLimit = Math.max(0, nonFycQueue.length - nonFycRes.processed);
    }
  }

  logger(formatR2Summary(summary));
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.includes("--test-r2")) {
    const res = await probeR2Connection();
    process.exit(res.ok ? 0 : 1);
  }
}
