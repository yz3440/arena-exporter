// ─── Are.na API v3 Types ────────────────────────────────────────────
// Shapes from the v3 OpenAPI spec (https://api.are.na/v3/openapi). Only the
// fields this exporter consumes are typed; everything else is omitted.

/** Pagination metadata attached to every v3 list response (`meta`). */
export interface PaginationMeta {
  current_page: number;
  next_page: number | null;
  prev_page: number | null;
  per_page: number;
  total_pages: number;
  total_count: number;
  has_more_pages: boolean;
}

/** Standard v3 list envelope: `{ data, meta }`. */
export interface ListResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

/** Markdown content object (v3 replaces v2's plain `content`/`description` strings). */
export interface MarkdownContent {
  markdown: string;
  html: string;
  plain: string;
}

/** Connection context, embedded on blocks/channels returned as channel contents. */
export interface ArenaConnection {
  position: number;
  connected_at: string;
}

export interface ArenaChannel {
  id: number;
  type: "Channel";
  title: string;
  slug: string;
  visibility: "public" | "private" | "closed";
  created_at: string;
  updated_at: string;
  owner?: { id: number } | null;
  counts?: {
    blocks: number;
    channels: number;
    contents: number;
    collaborators: number;
  };
  connection?: ArenaConnection | null;
}

export interface ArenaBlock {
  id: number;
  /** v3 discriminator: always "Block" for blocks (channels use `type: "Channel"`). */
  base_type: "Block";
  /** v3 block type, replaces v2's `class`. */
  type: "Text" | "Image" | "Link" | "Attachment" | "Embed" | "PendingBlock";
  title: string | null;
  content?: MarkdownContent | null;
  description?: MarkdownContent | null;
  source?: {
    url: string;
    provider?: { name: string; url: string } | null;
  } | null;
  image?: {
    small?: { src: string } | null;
    medium?: { src: string } | null;
  } | null;
  state: "processing" | "available" | "failed";
  created_at: string;
  updated_at: string;
  /** Present when the block is returned as part of channel contents. */
  connection?: ArenaConnection | null;
}

/** A single item in a channel's contents: either a block or a nested channel. */
export type ArenaContent = ArenaBlock | ArenaChannel;

// ─── Local Storage Types ────────────────────────────────────────────

export interface DbChannel {
  id: number;
  title: string;
  slug: string;
  status: string;
  length: number;
  created_at: string;
  updated_at: string;
  user_id: number;
  metadata: string | null;
}

export interface DbBlock {
  id: number;
  title: string | null;
  generated_title: string | null;
  class: string;
  content: string | null;
  description: string | null;
  source_url: string | null;
  source_provider: string | null;
  image_thumb: string | null;
  image_display: string | null;
  state: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface DbConnection {
  block_id: number;
  channel_id: number;
  position: number | null;
  connected_at: string | null;
}

export interface SyncProgress {
  phase: "channels" | "blocks" | "done" | "error";
  current: number;
  total: number;
  message: string;
}

export interface SyncStatus {
  channelCount: number;
  blockCount: number;
  connectionCount: number;
  lastSync: string | null;
}

export interface ChannelWithBlocks extends DbChannel {
  blocks: (DbBlock & { position: number | null; connected_at: string | null })[];
  block_count: number;
}

export interface ExportBlock extends DbBlock {
  channels: string[];
  connected_at: string | null;
}
