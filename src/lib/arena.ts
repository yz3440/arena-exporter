import type { ArenaChannel, ArenaBlock, ArenaContent, ListResponse } from "../types";
import { upsertChannel, upsertBlock, upsertConnection, setMeta, markChannelDone } from "./db";

const BASE_URL = "https://api.are.na/v3";
const PER_PAGE = 100; // v3 max page size (default 24); output is identical, just fewer requests
const RATE_LIMIT_MS = 2000;

export function getToken(): string {
  const token = localStorage.getItem("arena_token");
  if (!token) throw new Error("Are.na access token not set");
  return token;
}

export function getUserSlug(): string {
  const slug = localStorage.getItem("arena_user_slug");
  if (!slug) throw new Error("Are.na user slug not set");
  return slug;
}

export function hasCredentials(): boolean {
  return !!localStorage.getItem("arena_token") && !!localStorage.getItem("arena_user_slug");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function arenaFetch<T>(path: string, retries = 5): Promise<T> {
  const url = `${BASE_URL}${path}`;

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${getToken()}`,
        },
      });

      if (res.status === 429 || res.status >= 500) {
        const wait = Math.pow(2, attempt + 1) * 1000;
        console.log(`[Arena] ${res.status} on ${path}, retrying in ${wait}ms...`);
        await sleep(wait);
        continue;
      }

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        // Cloudflare 1015 rate limit
        if (res.status === 403 && body.includes("1015")) {
          const wait = Math.pow(2, attempt + 2) * 1000;
          console.log(`[Arena] Cloudflare rate limit on ${path}, retrying in ${wait}ms...`);
          await sleep(wait);
          continue;
        }
        throw new Error(`Are.na API error ${res.status}: ${body.slice(0, 200)}`);
      }

      return res.json() as Promise<T>;
    } catch (err) {
      if (err instanceof TypeError) {
        const wait = Math.pow(2, attempt + 1) * 1000;
        console.log(`[Arena] Network error on ${path}, retrying in ${wait}ms...`);
        await sleep(wait);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Are.na API: max retries exceeded for ${path}`);
}

// ─── Fetch all user channels (paginated) ────────────────────────────
// v3 has no `/users/{id}/channels`; the equivalent is the user's contents
// filtered to channels (`type=Channel`). Items come back as full Channel objects.

export async function fetchAllChannels(): Promise<ArenaChannel[]> {
  const slug = getUserSlug();
  const all: ArenaChannel[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    const data = await arenaFetch<ListResponse<ArenaContent>>(
      `/users/${slug}/contents?type=Channel&page=${page}&per=${PER_PAGE}`,
    );
    for (const item of data.data) {
      if (item.type === "Channel") all.push(item as ArenaChannel);
    }
    totalPages = data.meta.total_pages;
    page++;
    if (page <= totalPages) await sleep(RATE_LIMIT_MS);
  }

  return all;
}

// ─── Fetch channel contents (paginated) ─────────────────────────────
// Contents are a mixed list of blocks and nested channels; keep only blocks
// (v3 discriminator: `base_type === "Block"`, replacing v2's `base_class`).

async function fetchChannelContents(
  slug: string,
  onProgress?: (blocksFetched: number, totalBlocks: number) => void,
): Promise<ArenaBlock[]> {
  const blocks: ArenaBlock[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    const data = await arenaFetch<ListResponse<ArenaContent>>(
      `/channels/${slug}/contents?page=${page}&per=${PER_PAGE}`,
    );

    for (const item of data.data) {
      if ("base_type" in item && item.base_type === "Block") {
        blocks.push(item as ArenaBlock);
      }
    }

    onProgress?.(blocks.length, data.meta.total_count);
    totalPages = data.meta.total_pages;
    page++;
    if (page <= totalPages) await sleep(RATE_LIMIT_MS);
  }

  return blocks;
}

// ─── Sync a single channel ──────────────────────────────────────────

export async function syncSingleChannel(
  channel: { id: number; slug: string; title: string; length: number },
  onProgress: (blocksFetched: number, totalBlocks: number) => void,
) {
  const blocks = await fetchChannelContents(channel.slug, onProgress);

  for (const block of blocks) {
    await upsertBlock({
      id: block.id,
      title: block.title,
      generated_title: null, // removed in v3
      class: block.type, // v3 renamed `class` → `type`
      content: block.content?.markdown ?? null, // v3 content is a MarkdownContent object
      description: block.description?.markdown ?? null,
      source_url: block.source?.url ?? null,
      source_provider: block.source?.provider?.name ?? null,
      image_thumb: block.image?.small?.src ?? null, // v3: thumb → small.src
      image_display: block.image?.medium?.src ?? null, // v3: display → medium.src
      state: block.state,
      created_at: block.created_at,
      updated_at: block.updated_at,
    });

    await upsertConnection({
      block_id: block.id,
      channel_id: channel.id,
      position: block.connection?.position ?? null, // v3: position moved under `connection`
      connected_at: block.connection?.connected_at ?? null,
    });
  }

  await markChannelDone(channel.id);
  await setMeta("last_sync", new Date().toISOString());
}

// ─── Save channel metadata to DB ────────────────────────────────────

export async function saveChannelMeta(ch: ArenaChannel) {
  await upsertChannel({
    id: ch.id,
    title: ch.title,
    slug: ch.slug,
    status: ch.visibility, // v3 renamed `status` → `visibility` (same public/closed/private values)
    length: ch.counts?.contents ?? 0, // v3 moved length → counts.contents
    created_at: ch.created_at,
    updated_at: ch.updated_at,
    user_id: ch.owner?.id ?? 0, // v3 replaced user_id with owner.id
    metadata: null, // v3 removed kind/published/open/collaboration/follower_count (this blob was never read)
  });
}
