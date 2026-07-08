import fs from "node:fs";
import path from "node:path";
import { POOL_DIR } from "../config.js";
import { loadPool } from "../judge/judge.js";

/**
 * Pool manager. `add <url> [id]` fetches a Substack post via the public JSON API
 * (<origin>/api/v1/posts/<slug>) and saves cleaned text to pool/<id>.md.
 */

function stripHtml(html: string): string {
  let s = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/blockquote|\/div)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "");
  const entities: Record<string, string> = {
    "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'",
    "&nbsp;": " ", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…",
    "&ldquo;": "“", "&rdquo;": "”", "&lsquo;": "‘", "&rsquo;": "’",
  };
  s = s.replace(/&[a-z]+;|&#\d+;/gi, (m) => {
    if (entities[m]) return entities[m];
    const num = m.match(/&#(\d+);/);
    if (num) return String.fromCharCode(Number(num[1]));
    return m;
  });
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

/** Extract a JSON string value (handling escapes) starting right after `"key":"` */
function extractJsonString(haystack: string, key: string): string | null {
  const marker = `"${key}":"`;
  const start = haystack.indexOf(marker);
  if (start < 0) return null;
  let i = start + marker.length;
  let out = "";
  while (i < haystack.length) {
    const ch = haystack[i];
    if (ch === "\\") {
      const next = haystack[i + 1];
      if (next === "u") {
        out += String.fromCharCode(parseInt(haystack.slice(i + 2, i + 6), 16));
        i += 6;
      } else {
        out += next === "n" ? "\n" : next === "t" ? "\t" : next;
        i += 2;
      }
    } else if (ch === '"') {
      return out;
    } else {
      out += ch;
      i++;
    }
  }
  return null;
}

/** Recursively find the first string value under the given key anywhere in an object. */
function deepFind(obj: any, key: string): string | null {
  if (obj === null || typeof obj !== "object") return null;
  if (typeof obj[key] === "string" && obj[key].length > 100) return obj[key];
  for (const v of Object.values(obj)) {
    const found = deepFind(v, key);
    if (found) return found;
  }
  return null;
}

/** Substack profile posts (substack.com/@user/p-12345) embed the body in page HTML. */
async function addFromProfilePost(url: string, id?: string) {
  const res = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const html = await res.text();
  let bodyHtml = extractJsonString(html, "body_html");
  if (!bodyHtml) {
    // Profile pages nest the data in window._preloads = JSON.parse("...") — quotes
    // escaped, so the plain marker misses. Extract the literal and double-parse.
    const m = html.match(/_preloads\s*=\s*JSON\.parse\("/);
    if (m) {
      const start = m.index! + m[0].length;
      let i = start;
      while (i < html.length && !(html[i] === '"' && html[i - 1] !== "\\")) {
        // skip escaped quote pairs properly: count preceding backslashes
        if (html[i] === '"') {
          let bs = 0;
          for (let j = i - 1; j >= 0 && html[j] === "\\"; j--) bs++;
          if (bs % 2 === 0) break;
        }
        i++;
      }
      try {
        const inner = JSON.parse(`"${html.slice(start, i)}"`);
        const obj = JSON.parse(inner);
        bodyHtml = deepFind(obj, "body_html");
      } catch (err: any) {
        console.error(`[pool] preloads parse failed: ${err.message}`);
      }
    }
  }
  if (!bodyHtml) throw new Error("Could not find body_html in page");
  const titleMatch = html.match(/property="og:title" content="([^"]+)"/);
  const title = titleMatch ? titleMatch[1] : url;
  const text = stripHtml(bodyHtml);
  const fileId = id ?? url.split("/").pop()!;
  fs.mkdirSync(POOL_DIR, { recursive: true });
  const outPath = path.join(POOL_DIR, `${fileId}.md`);
  fs.writeFileSync(outPath, `# ${title}\n\n${text}`);
  console.log(`Saved ${outPath} (${text.split(/\s+/).length} words)`);
}

async function addFromUrl(url: string, id?: string) {
  if (/substack\.com\/@[^/]+\/p-\d+/.test(url)) return addFromProfilePost(url, id);
  const m = url.match(/^(https?:\/\/[^/]+)\/p\/([^/?#]+)/);
  if (!m) throw new Error(`Not a recognizable Substack post URL: ${url}`);
  const [, origin, slug] = m;
  const apiUrl = `${origin}/api/v1/posts/${slug}`;
  console.log(`Fetching ${apiUrl}`);
  const res = await fetch(apiUrl, { headers: { "user-agent": "Mozilla/5.0 (pool-fetcher)" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${apiUrl}`);
  const post: any = await res.json();
  if (!post.body_html) throw new Error(`No body_html in response (paywalled?)`);
  const text = stripHtml(post.body_html);
  const title = post.title ?? slug;
  const fileId = id ?? slug;
  fs.mkdirSync(POOL_DIR, { recursive: true });
  const outPath = path.join(POOL_DIR, `${fileId}.md`);
  fs.writeFileSync(outPath, `# ${title}\n\n${text}`);
  console.log(`Saved ${outPath} (${text.split(/\s+/).length} words)`);
}

/**
 * Pull contest entries (long top-level comments) from pb's contest post.
 * Re-run as the deadline approaches — entries land in comments over time.
 */
async function pullEntrants(minWords = 800) {
  const origin = "https://philosophybear.substack.com";
  const post: any = await (await fetch(`${origin}/api/v1/posts/bears-automated-writing-contest-a`)).json();
  const data: any = await (await fetch(`${origin}/api/v1/post/${post.id}/comments?all_comments=true`)).json();
  let saved = 0;
  for (const c of data.comments ?? []) {
    const body: string = c.body ?? "";
    const words = body.split(/\s+/).length;
    if (words < minWords) continue;
    const fileId = `entrant-${c.id}`;
    fs.mkdirSync(POOL_DIR, { recursive: true });
    fs.writeFileSync(path.join(POOL_DIR, `${fileId}.md`), `# Contest entrant ${c.id}\n\n${body.trim()}`);
    console.log(`Saved ${fileId} (${words} words)`);
    saved++;
  }
  console.log(saved ? `${saved} entrant(s) saved.` : `No comments over ${minWords} words yet — re-run closer to the deadline.`);
}

const [cmd, ...rest] = process.argv.slice(2);

if (cmd === "add") {
  const [url, id] = rest;
  await addFromUrl(url, id);
} else if (cmd === "entrants") {
  await pullEntrants(rest[0] ? Number(rest[0]) : undefined);
} else if (cmd === "list") {
  for (const e of loadPool()) {
    console.log(`${e.id.padEnd(35)} ${String(e.words).padStart(6)} words  ${e.title.slice(0, 60)}`);
  }
} else {
  console.log("Usage: npm run pool -- add <substack-url> [id] | entrants [minWords] | list");
}
