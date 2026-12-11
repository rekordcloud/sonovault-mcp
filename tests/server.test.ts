import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { SonoVault } from "sonovault";
import { beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";

const TRACK = {
  id: 123,
  title: "One More Time",
  artists: [{ id: 1, name: "Daft Punk" }],
  isrc: "GBDUW0000053",
  releases: [],
  duration: 320,
  bpm: 123,
  key_alphanumeric: "10B",
  key_musical: "D",
  key_open: "3d",
  keys: [{ key_alphanumeric: "10B", key_musical: "D", key_open: "3d", source: "openkeyscan" }],
  genre: ["House"],
  subgenre: [],
};

const UNANALYSED = { bpm: null, key_alphanumeric: null, key_musical: null, key_open: null, keys: [] };

function fakeSv(overrides: Record<string, unknown> = {}) {
  const err403 = Object.assign(new Error("Paid plan required"), { status: 403 });
  return {
    tracks: {
      search: async () => ({ results: [TRACK], next_cursor: null }),
      get: async (id: number) => ({ ...TRACK, id }),
      byIsrc: async () => TRACK,
      iswc: async () => ({ sonovault_id: 123, isrc: "GBDUW0000053", iswcs: [{ iswc: "T0710204399", title: "ONE MORE TIME" }] }),
      byIswc: async () => ({ iswc: "T0710204399", results: [TRACK] }),
      links: async () => ({ track_id: 123, title: TRACK.title, links: [{ source: "spotify", external_id: "x", url: "https://open.spotify.com/track/x" }] }),
      resolve: async () => ({ results: [{ input: "GBDUW0000053", status: "matched", track: TRACK, links: [] }], partial: false, processed: 1, credits_used: 1, credits_remaining: 999, message: null }),
      browse: async () => {
        throw err403;
      },
    },
    artists: {
      search: async () => ({
        results: [{ id: 1, name: "Daft Punk", country: "France", wikidata_id: "Q185828", musicbrainz_id: "056e4f3e-d505-4dad-8ec1-d04f521cbb56" }],
        next_cursor: null,
      }),
      releases: async () => ({ results: [], next_cursor: null }),
    },
    labels: {
      search: async () => ({ results: [{ id: 10, name: "Virgin" }], next_cursor: null }),
      releases: async () => ({ results: [], next_cursor: null }),
    },
    releases: {
      search: async () => ({ results: [], next_cursor: null }),
      byUpc: async (upc: string) => ({
        upc,
        results: [{ id: 1384, title: "Discovery", artist: { id: 1, name: "Daft Punk" }, label: { id: 10, name: "Virgin" }, release_date: "2001-03-12", digital_upc: upc, formats: ["digital"] }],
      }),
      get: async () => ({
        id: 1,
        title: "Discovery",
        musicbrainz_release_ids: ["bd3bb36e-16c8-438f-850e-dfbf4d1478f0"],
        musicbrainz_release_group_ids: ["48117b90-a16e-34ca-a514-19c702df1158"],
        tracks: [
          { id: 1, title: "One More Time", artists: [], isrc: "GBDUW0000053", duration: 320, bpm: 123, key_alphanumeric: "10B", key_musical: "D", key_open: "3d", keys: TRACK.keys, genre: [], subgenre: [], disc_number: 1, track_number: 1 },
          { id: 2, title: "Aerodynamic", artists: [], isrc: null, duration: 212, ...UNANALYSED, genre: [], subgenre: [], disc_number: 1, track_number: 2 },
          { id: 3, title: "Unknown Slot", artists: [], isrc: null, duration: null, ...UNANALYSED, genre: [], subgenre: [], disc_number: null, track_number: null },
        ],
      }),
    },
    genres: { list: async () => ({ genres: [{ id: 1, name: "House", type: "main" }] }) },
    changes: {
      list: async (p: { cursor?: string; limit?: number }) => ({
        changes: [{ seq: 42, entity_type: "track", entity_id: 51007231, kind: "merged", merged_into: 17725318, reason: "duplicate", created_at: "2026-12-11T09:20:45.000Z" }],
        next_cursor: "42",
        has_more: false,
        _params: p,
      }),
    },
    ...overrides,
  } as unknown as SonoVault;
}

async function connect(sv: SonoVault) {
  const server = createServer(sv);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

describe("sonovault-mcp", () => {
  let client: Client;

  beforeAll(async () => {
    client = await connect(fakeSv());
  });

  it("lists all tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        "browse_tracks",
        "get_artist_releases",
        "get_label_releases",
        "get_platform_links",
        "get_recordings_of_work",
        "get_release",
        "get_release_by_upc",
        "get_track",
        "get_work_codes",
        "list_catalog_changes",
        "list_genres",
        "lookup_isrc",
        "resolve_tracks",
        "search_artists",
        "search_labels",
        "search_releases",
        "search_tracks",
      ].sort(),
    );
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
    }
  });

  it("get_release_by_upc passes the barcode through and returns the release", async () => {
    const result = await client.callTool({ name: "get_release_by_upc", arguments: { upc: "724384960650" } });
    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    const body = JSON.parse(text);
    expect(body.upc).toBe("724384960650");
    expect(body.results[0].title).toBe("Discovery");
    expect(body.results[0].formats).toEqual(["digital"]);
  });

  it("list_catalog_changes passes cursor and limit through and returns the page", async () => {
    const result = await client.callTool({ name: "list_catalog_changes", arguments: { cursor: "41", limit: 10 } });
    const body = JSON.parse((result.content as Array<{ type: string; text: string }>)[0].text);
    expect(result.isError).toBeFalsy();
    expect(body._params).toEqual({ cursor: "41", limit: 10 });
    expect(body.changes[0]).toMatchObject({ kind: "merged", merged_into: 17725318 });
    expect(body.next_cursor).toBe("42");
  });

  it("list_catalog_changes rejects a cursor that is not a feed position", async () => {
    const result = await client.callTool({ name: "list_catalog_changes", arguments: { cursor: "abc" } });
    expect(result.isError).toBe(true);
  });

  it("search_tracks returns track JSON", async () => {
    const result = await client.callTool({
      name: "search_tracks",
      arguments: { artist: "Daft Punk", title: "One More Time" },
    });
    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    const parsed = JSON.parse(text);
    expect(parsed.results[0].isrc).toBe("GBDUW0000053");
    expect(result.isError).toBeFalsy();
  });

  it("get_label_releases and get_artist_releases pass the date range through", async () => {
    const calls: unknown[] = [];
    const sv = fakeSv({
      labels: { releases: async (id: number, p: unknown) => (calls.push(["label", id, p]), { results: [], next_cursor: null }) },
      artists: { releases: async (id: number, p: unknown) => (calls.push(["artist", id, p]), { results: [], next_cursor: null }) },
    });
    const c = await connect(sv);
    await c.callTool({ name: "get_label_releases", arguments: { label_id: 11933, from: "2026-09-11", until: "2026-09-11" } });
    await c.callTool({ name: "get_artist_releases", arguments: { artist_id: 42, from: "2001-01-01" } });
    expect(calls).toEqual([
      ["label", 11933, { limit: undefined, cursor: undefined, from: "2026-09-11", until: "2026-09-11" }],
      ["artist", 42, { limit: undefined, cursor: undefined, from: "2001-01-01", until: undefined }],
    ]);
  });

  it("rejects a malformed release date", async () => {
    const result = await client.callTool({ name: "get_label_releases", arguments: { label_id: 1, from: "11-09-2026" } });
    expect(result.isError).toBe(true);
  });

  it("get_work_codes passes isrc through", async () => {
    const result = await client.callTool({
      name: "get_work_codes",
      arguments: { isrc: "GBDUW0000053" },
    });
    const parsed = JSON.parse((result.content as Array<{ text: string }>)[0].text);
    expect(parsed.iswcs[0].iswc).toBe("T0710204399");
  });

  it("resolve_tracks accepts mixed item shapes", async () => {
    const result = await client.callTool({
      name: "resolve_tracks",
      arguments: { input_type: "isrc", items: ["GBDUW0000053"] },
    });
    const parsed = JSON.parse((result.content as Array<{ text: string }>)[0].text);
    expect(parsed.results[0].status).toBe("matched");
  });

  it("get_platform_links passes deezer_id and soundcloud_id through", async () => {
    const calls: unknown[] = [];
    const sv = fakeSv({
      tracks: {
        links: async (p: unknown) => (
          calls.push(p),
          {
            track_id: 123,
            title: TRACK.title,
            links: [
              { source: "deezer", external_id: "3135556", url: "https://www.deezer.com/track/3135556" },
              { source: "soundcloud", external_id: "255227981", url: "https://soundcloud.com/daftpunk/one-more-time" },
            ],
          }
        ),
      },
    });
    const c = await connect(sv);
    const result = await c.callTool({ name: "get_platform_links", arguments: { deezer_id: "3135556" } });
    await c.callTool({ name: "get_platform_links", arguments: { soundcloud_id: "255227981" } });
    expect(calls).toEqual([{ deezer_id: "3135556" }, { soundcloud_id: "255227981" }]);
    const parsed = JSON.parse((result.content as Array<{ text: string }>)[0].text);
    expect(parsed.links.map((l: { source: string }) => l.source)).toEqual(["deezer", "soundcloud"]);
  });

  it("resolve_tracks accepts deezer_id and soundcloud_id input types", async () => {
    const calls: unknown[] = [];
    const sv = fakeSv({
      tracks: {
        resolve: async (b: unknown) => (
          calls.push(b),
          { results: [], partial: false, processed: 0, credits_used: 0, credits_remaining: 1000, message: null }
        ),
      },
    });
    const c = await connect(sv);
    for (const [input_type, item] of [["deezer_id", "3135556"], ["soundcloud_id", "255227981"]]) {
      const result = await c.callTool({ name: "resolve_tracks", arguments: { input_type, items: [item] } });
      expect(result.isError).toBeFalsy();
    }
    expect(calls).toEqual([
      { input_type: "deezer_id", items: ["3135556"] },
      { input_type: "soundcloud_id", items: ["255227981"] },
    ]);
  });

  it("rejects invalid arguments via schema validation", async () => {
    const result = await client.callTool({
      name: "search_tracks",
      arguments: { artist: "Daft Punk" }, // missing required title
    });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0].text;
    expect(text).toMatch(/validation|Invalid arguments/i);
  });

  it("surfaces API errors as tool errors, not protocol failures", async () => {
    const result = await client.callTool({ name: "browse_tracks", arguments: { genre: "House" } });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0].text;
    expect(text).toContain("Error");
  });

  it("get_release returns the tracklist with disc and track numbers", async () => {
    const result = await client.callTool({ name: "get_release", arguments: { id: 1 } });
    const body = JSON.parse((result as any).content[0].text);

    expect(body.tracks.map((t: any) => t.track_number)).toEqual([1, 2, null]);
    expect(body.tracks[0].disc_number).toBe(1);
  });

  it("get_release keeps an unknown position null rather than 0", async () => {
    const result = await client.callTool({ name: "get_release", arguments: { id: 1 } });
    const body = JSON.parse((result as any).content[0].text);

    const unknown = body.tracks.find((t: any) => t.title === "Unknown Slot");
    expect(unknown.track_number).toBeNull();
    expect(unknown.disc_number).toBeNull();
  });

  it("get_release returns the MusicBrainz id arrays", async () => {
    const result = await client.callTool({ name: "get_release", arguments: { id: 1 } });
    const body = JSON.parse((result as any).content[0].text);

    expect(body.musicbrainz_release_ids).toEqual(["bd3bb36e-16c8-438f-850e-dfbf4d1478f0"]);
    expect(body.musicbrainz_release_group_ids).toEqual(["48117b90-a16e-34ca-a514-19c702df1158"]);
  });

  it("search_artists returns musicbrainz_id alongside wikidata_id", async () => {
    const result = await client.callTool({ name: "search_artists", arguments: { name: "Daft Punk" } });
    const body = JSON.parse((result as any).content[0].text);

    expect(body.results[0].musicbrainz_id).toBe("056e4f3e-d505-4dad-8ec1-d04f521cbb56");
    expect(body.results[0].wikidata_id).toBe("Q185828");
  });

  it("describes the tracklist ordering and the artist identifiers in the tool text", async () => {
    const { tools } = await client.listTools();
    const release = tools.find((t) => t.name === "get_release");
    const artists = tools.find((t) => t.name === "search_artists");

    expect(release?.description).toMatch(/playing order/);
    expect(release?.description).toMatch(/musicbrainz_release_ids/);
    expect(release?.description).toMatch(/track_number/);
    expect(artists?.description).toMatch(/musicbrainz_id/);
  });

  it("passes bpm and the key fields through untouched", async () => {
    const result = await client.callTool({ name: "lookup_isrc", arguments: { isrc: "GBDUW0000053" } });
    const body = JSON.parse((result as any).content[0].text);

    expect(body.bpm).toBe(123);
    expect(body.key_alphanumeric).toBe("10B");
    expect(body.key_musical).toBe("D");
    expect(body.key_open).toBe("3d");
    expect(body.keys).toEqual([{ key_alphanumeric: "10B", key_musical: "D", key_open: "3d", source: "openkeyscan" }]);
  });

  it("get_release carries bpm and key per track, null when not analysed", async () => {
    const result = await client.callTool({ name: "get_release", arguments: { id: 1 } });
    const body = JSON.parse((result as any).content[0].text);

    expect(body.tracks[0].bpm).toBe(123);
    expect(body.tracks[0].key_open).toBe("3d");
    expect(body.tracks[1].bpm).toBeNull();
    expect(body.tracks[1].key_alphanumeric).toBeNull();
    expect(body.tracks[1].keys).toEqual([]);
  });

  it("tells the model which track tools return BPM and key", async () => {
    const { tools } = await client.listTools();
    for (const name of ["search_tracks", "get_track", "lookup_isrc", "get_release"]) {
      const description = tools.find((t) => t.name === name)?.description ?? "";
      expect(description, name).toMatch(/BPM/);
      expect(description, name).toMatch(/key_alphanumeric|bpm\/key_\*/);
    }
  });
});
