import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SonoVault, SonoVaultError } from "sonovault";
import { z } from "zod";

export const SERVER_VERSION = "1.6.0";

/** Serialize an API result as a pretty-printed JSON text block. */
function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

/** Turn API errors into readable tool errors instead of protocol failures. */
function toolError(err: unknown) {
  const message =
    err instanceof SonoVaultError
      ? `SonoVault API error (HTTP ${err.status}): ${err.message}` +
        (err.isForbidden ? " (this endpoint needs a paid SonoVault tier)" : "") +
        (err.isAuthError ? " (check SONOVAULT_API_KEY)" : "")
      : `Error: ${(err as Error).message}`;
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/** How every track-returning tool describes the tempo and key fields. */
const KEY_BPM =
  "bpm (full tempo, e.g. 123) and musical key in three notations: key_alphanumeric (e.g. '10B'), key_musical (e.g. 'D', 'F#m') and key_open (Open Key, e.g. '3d'), plus keys[] with one entry per source. All null (keys empty) when the track has not been analysed.";

/** A calendar day, as the API's release-date filters take it. */
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

function wrap<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      return json(await fn(...args));
    } catch (err) {
      return toolError(err);
    }
  };
}

/**
 * Build the MCP server around a SonoVault client. The client is injected so
 * tests can pass a fake.
 */
export function createServer(sv: SonoVault): McpServer {
  const server = new McpServer({ name: "sonovault", version: SERVER_VERSION });

  server.registerTool(
    "search_tracks",
    {
      title: "Search tracks",
      description:
        "Search the SonoVault catalog (93M+ tracks) by artist and title. Both are required; there is no free-text search. Returns ISRC, genre, duration, BPM, musical key, artist credits, and release info (album, label, release date) per track. Tempo and key: " +
        KEY_BPM,
      inputSchema: {
        artist: z.string().describe("Artist name, e.g. 'Daft Punk'"),
        title: z.string().describe("Track title, e.g. 'One More Time'"),
        limit: z.number().int().min(1).max(100).optional().describe("Max results (default 20)"),
      },
    },
    wrap(async ({ artist, title, limit }) => sv.tracks.search({ artist, title, limit })),
  );

  server.registerTool(
    "get_track",
    {
      title: "Get track by ID",
      description: "Fetch one track by its SonoVault track ID, with full metadata (ISRC, genre, duration, BPM, musical key, artist credits, releases). If the ID was merged into another track, returns that track with merged_into set to its ID; a track removed from the catalog returns an HTTP 410 error. Tempo and key: " + KEY_BPM,
      inputSchema: { id: z.number().int().describe("SonoVault track ID") },
    },
    wrap(async ({ id }) => sv.tracks.get(id)),
  );

  server.registerTool(
    "lookup_isrc",
    {
      title: "Look up a track by ISRC",
      description:
        "Exact lookup of a recording by its ISRC (International Standard Recording Code, e.g. GBDUW0000053). Returns the track's full metadata, including BPM and musical key. Tempo and key: " +
        KEY_BPM,
      inputSchema: { isrc: z.string().describe("ISRC code, e.g. GBDUW0000053") },
    },
    wrap(async ({ isrc }) => sv.tracks.byIsrc(isrc)),
  );

  server.registerTool(
    "get_work_codes",
    {
      title: "Recording to composition (ISWC)",
      description:
        "Find the ISWC work code(s) behind a recording, by ISRC or SonoVault track ID. Useful for royalty and publishing workflows. By ISRC it returns the works linked to that exact ISRC (basis \"isrc\"), falling back to every work on the recording (basis \"recording\") when none is. One recording can carry several ISWCs (medleys, samples, a song registered under more than one ISWC).",
      inputSchema: {
        isrc: z.string().optional().describe("ISRC of the recording"),
        track_id: z.number().int().optional().describe("SonoVault track ID (alternative to isrc)"),
      },
    },
    wrap(async ({ isrc, track_id }) => sv.tracks.iswc({ isrc, id: track_id })),
  );

  server.registerTool(
    "get_recordings_of_work",
    {
      title: "Composition to recordings (ISWC)",
      description:
        "List every recording of a musical work by its ISWC (e.g. T0710204399 or T-071.020.439-9). Returns recordings sorted by popularity, each with a representative ISRC.",
      inputSchema: {
        iswc: z.string().describe("ISWC work code"),
        limit: z.number().int().min(1).max(200).optional().describe("Max recordings (default 50)"),
      },
    },
    wrap(async ({ iswc, limit }) => sv.tracks.byIswc(iswc, { limit })),
  );

  server.registerTool(
    "get_platform_links",
    {
      title: "Cross-platform links",
      description:
        "Resolve a track to its ID and deep link on every supported platform: Spotify, Apple Music, Tidal, Beatport, Discogs, MusicBrainz, YouTube, Deezer, SoundCloud. Identify the track by exactly one of: SonoVault id, ISRC, or any platform's ID.",
      inputSchema: {
        id: z.number().int().optional().describe("SonoVault track ID"),
        isrc: z.string().optional(),
        spotify_id: z.string().optional(),
        applemusic_id: z.string().optional(),
        tidal_id: z.string().optional(),
        beatport_id: z.string().optional(),
        discogs_id: z
          .string()
          .optional()
          .describe("Discogs track key: release ID plus track position, e.g. '2844-A'. A bare release ID matches nothing."),
        musicbrainz_id: z.string().optional(),
        youtube_id: z.string().optional(),
        deezer_id: z.string().optional(),
        soundcloud_id: z.string().optional().describe("SoundCloud track ID, a numeric string"),
      },
    },
    wrap(async (params) => sv.tracks.links(params)),
  );

  server.registerTool(
    "resolve_tracks",
    {
      title: "Bulk resolve",
      description:
        "Resolve up to 100 inputs in one call to canonical tracks plus cross-platform links. input_type picks the key: 'track_name' (items are {artist, title} objects), 'isrc', 'sonovault_id', or a platform id type ('spotify_id', 'applemusic_id', 'tidal_id', 'beatport_id', 'discogs_id', 'musicbrainz_id', 'deezer_id', 'soundcloud_id'). A discogs_id item is a Discogs track key (release ID plus track position, e.g. '2844-A'), not a bare release ID. Each matched track carries the same fields as get_track, including BPM and musical key. Costs one API credit per line.",
      inputSchema: {
        input_type: z.enum([
          "track_name",
          "isrc",
          "sonovault_id",
          "spotify_id",
          "applemusic_id",
          "tidal_id",
          "beatport_id",
          "discogs_id",
          "musicbrainz_id",
          "deezer_id",
          "soundcloud_id",
        ]),
        items: z
          .array(z.union([z.string(), z.object({ artist: z.string(), title: z.string() })]))
          .min(1)
          .max(100)
          .describe("Strings for id/isrc types; {artist, title} objects for track_name"),
      },
    },
    wrap(async ({ input_type, items }) => sv.tracks.resolve({ input_type, items })),
  );

  server.registerTool(
    "search_artists",
    {
      title: "Search artists",
      description: "Search artists by name. Returns id, name, country, formation year, release count, and the wikidata_id and musicbrainz_id identifiers for joining against external datasets.",
      inputSchema: {
        name: z.string().describe("Artist name to search for"),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    wrap(async ({ name, limit }) => sv.artists.search({ name, limit })),
  );

  server.registerTool(
    "get_artist_releases",
    {
      title: "Artist releases",
      description: "An artist's releases, newest first. Use the cursor from a previous call for the next page. Optional from/until (YYYY-MM-DD, inclusive) limit it to a release-date range.",
      inputSchema: {
        artist_id: z.number().int().describe("SonoVault artist ID (from search_artists)"),
        limit: z.number().int().min(1).max(100).optional(),
        cursor: z.string().optional().describe("next_cursor from the previous page"),
        from: DATE.optional().describe("Only releases dated on or after this day (YYYY-MM-DD)"),
        until: DATE.optional().describe("Only releases dated on or before this day (YYYY-MM-DD)"),
      },
    },
    wrap(async ({ artist_id, limit, cursor, from, until }) => sv.artists.releases(artist_id, { limit, cursor, from, until })),
  );

  server.registerTool(
    "search_labels",
    {
      title: "Search record labels",
      description: "Search record labels by name. Returns id, name, and release count.",
      inputSchema: {
        name: z.string().describe("Label name to search for"),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    wrap(async ({ name, limit }) => sv.labels.search({ name, limit })),
  );

  server.registerTool(
    "get_label_releases",
    {
      title: "Label releases",
      description: "A label's releases, newest first, with artist per release. Cursor-paginated. Optional from/until (YYYY-MM-DD, inclusive) limit it to a release-date range; pass the same day for both to see what the label released that day.",
      inputSchema: {
        label_id: z.number().int().describe("SonoVault label ID (from search_labels)"),
        limit: z.number().int().min(1).max(100).optional(),
        cursor: z.string().optional(),
        from: DATE.optional().describe("Only releases dated on or after this day (YYYY-MM-DD)"),
        until: DATE.optional().describe("Only releases dated on or before this day (YYYY-MM-DD)"),
      },
    },
    wrap(async ({ label_id, limit, cursor, from, until }) => sv.labels.releases(label_id, { limit, cursor, from, until })),
  );

  server.registerTool(
    "search_releases",
    {
      title: "Search releases (albums)",
      description: "Search releases by title, optionally narrowed by artist name. Each result carries digital_upc, the UPC the release was delivered to digital stores with (null when no digital edition carries one), so an artist and album title are enough to answer \"what is the UPC of this album\".",
      inputSchema: {
        title: z.string().describe("Release/album title"),
        artist: z.string().optional().describe("Artist name to narrow the match"),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    wrap(async ({ title, artist, limit }) => sv.releases.search({ title, artist, limit })),
  );

  server.registerTool(
    "get_release_by_upc",
    {
      title: "Find a release by UPC or EAN",
      description: "Find the release behind a UPC, EAN or GTIN barcode: title, artist, label, release date, the formats that carry the barcode (cd, vinyl, digital, ...) and its digital_upc. Accepts 8 to 14 digits; spaces and hyphens are ignored, and a 12-digit UPC-A finds the same release as its 13-digit EAN form with a leading zero. Only barcodes with title evidence on the release are matched, so a barcode reused across unrelated compilations does not return them. Returns an error with status 404 when no release carries the barcode. Use get_release with the returned id for the tracklist. To go the other way (album to UPC), use search_releases and read digital_upc.",
      inputSchema: {
        upc: z.string().describe("The barcode: UPC-A, EAN-13 or GTIN-14, e.g. 724384960650"),
      },
    },
    wrap(async ({ upc }) => sv.releases.byUpc(upc)),
  );

  server.registerTool(
    "get_release",
    {
      title: "Get release with tracklist",
      description: "Fetch one release by SonoVault release ID, including its full tracklist with ISRCs, BPM and musical key per track (same bpm/key_* fields as get_track, null when not analysed). Tracks come back in playing order, each with disc_number and track_number; a track whose position is unknown sorts last with both null. A SonoVault release groups every edition of an album onto one record, so the response also carries an editions array naming the real editions behind it, each with its provider, format, release date, barcode, country, track count, label and catalog number (pressings of one album often carry different labels); pass one of their ids as `edition` to render that edition's numbering instead of the default consensus. digital_upc is the UPC the release was delivered to digital stores with (12-digit UPC-A, or 13-digit EAN when it does not fit), null when no digital edition carries one. musicbrainz_release_ids and musicbrainz_release_group_ids are arrays for the same reason.",
      inputSchema: {
        id: z.number().int().describe("SonoVault release ID"),
        edition: z.number().int().optional().describe("Edition id from the response's editions array. Renders that edition's track numbering; tracks it does not carry keep a null position and come last."),
      },
    },
    wrap(async ({ id, edition }) => sv.releases.get(id, { edition })),
  );

  server.registerTool(
    "list_genres",
    {
      title: "List genres",
      description: "The canonical SonoVault genre hierarchy: 25 main genres plus subgenres, with IDs.",
      inputSchema: {},
    },
    wrap(async () => sv.genres.list()),
  );

  server.registerTool(
    "list_catalog_changes",
    {
      title: "Catalog change feed",
      description:
        "Records removed from the SonoVault catalog, merged into another record, or corrected for legal reasons, oldest first. Each change has seq, entity_type (track, release, artist, label), entity_id, kind (removed, merged, corrected), merged_into (the replacing ID for merged, else null), reason and created_at. Use it to check whether stored SonoVault IDs are still valid: delete removed ones, replace merged ones with merged_into, re-fetch corrected ones. Pass the returned next_cursor as cursor to continue; has_more says whether more events are waiting. Free: does not count toward the monthly quota.",
      inputSchema: {
        cursor: z.string().regex(/^\d+$/, "Expected a next_cursor value").optional().describe("next_cursor from a previous call; omit to start from the beginning"),
        limit: z.number().int().min(1).max(1000).optional().describe("Events per page (default 500)"),
      },
    },
    wrap(async ({ cursor, limit }) => sv.changes.list({ cursor, limit })),
  );

  server.registerTool(
    "browse_tracks",
    {
      title: "Browse the catalog",
      description:
        "Discover tracks by filter: label ID, artist ID, genre name or genre ID (from list_genres), or release year. At least one filter is required. Needs a paid SonoVault tier; free-tier keys get a 403.",
      inputSchema: {
        label_id: z.number().int().optional(),
        artist_id: z.number().int().optional(),
        genre: z.string().optional().describe("Exact genre name (mutually exclusive with genre_id)"),
        genre_id: z.number().int().optional().describe("Canonical genre ID (mutually exclusive with genre)"),
        year: z.number().int().min(1900).max(2100).optional(),
        randomize: z.boolean().optional().describe("Sample randomly instead of newest first"),
      },
    },
    wrap(async ({ label_id, artist_id, genre, genre_id, year, randomize }) =>
      sv.tracks.browse({ labelId: label_id, artistId: artist_id, genre, genreId: genre_id, year, randomize }),
    ),
  );

  return server;
}
