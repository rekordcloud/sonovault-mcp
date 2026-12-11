# Changelog

All notable changes to this package are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [1.6.0] - 2026-12-11

### Added

- `list_catalog_changes`: the catalog change feed (`GET /v1/changes`), records that were removed, merged into another record, or corrected for legal reasons, with a `cursor` to continue from. Free: does not count toward the monthly quota.
- `get_track` describes `merged_into` (set when the ID was merged into another track) and the 410 error for a removed track.

### Changed

- Requires `sonovault` ^4.8.0.

## [1.5.0] - 2026-11-29

### Added

- Deezer and SoundCloud are now link platforms. `get_platform_links` accepts `deezer_id` and `soundcloud_id` (a numeric string) and can return `deezer` and `soundcloud` links, and `resolve_tracks` accepts `input_type` `deezer_id` and `soundcloud_id`.

### Changed

- Requires `sonovault` ^4.7.0.

## [1.4.0] - 2026-11-22

### Added

- `get_release_by_upc`: find the release behind a UPC, EAN or GTIN barcode (`GET /v1/releases/upc/:upc`). Returns the title, artist, label, release date, the formats that carry the barcode and its `digital_upc`. Accepts 8 to 14 digits, and a 12-digit UPC-A finds the same release as its 13-digit EAN form. Free tier.

### Changed

- `search_releases` describes the `digital_upc` now on every result, so an assistant can answer "what is the UPC of this album" from an artist and title. Requires sonovault 4.6.0.

## [1.3.1] - 2026-11-16

### Changed

- `get_release` describes the new `digital_upc` field: the UPC a release was delivered to digital stores with (12-digit UPC-A, or the 13-digit EAN when it does not fit), so an assistant can answer "what is the UPC of this release" without picking among CD and vinyl barcodes. Requires sonovault 4.5.1 for the typed field.

## [1.3.0] - 2026-10-19

### Added

- Tracks now come back with BPM and musical key: `bpm` (full tempo), `key_alphanumeric` (e.g. `10B`), `key_musical` (e.g. `D`, `F#m`), `key_open` (Open Key, e.g. `3d`) and `keys` (one entry per source). `search_tracks`, `get_track`, `lookup_isrc`, `resolve_tracks` and `get_release` say so in their descriptions, so an assistant can answer harmonic-mixing and tempo questions. The values are null when a track has not been analysed. Key comes from OpenKeyScan and BPM from the Lexicon DJ beat detector, both run by SonoVault on the audio.

### Changed

- README FAQ and `skill/SKILL.md` no longer say BPM and key are excluded; they explain the three key notations instead. Popularity scores, energy, danceability, artwork and lyrics remain unavailable.

## [1.2.1] - 2026-09-25

### Changed

- `get_platform_links` and `resolve_tracks` explain that `discogs_id` is a Discogs track key (release ID plus track position, e.g. `2844-A`). A bare release ID returns not found, and assistants were likely to guess one.

## [1.2.0] - 2026-09-19

### Added

- `get_label_releases` and `get_artist_releases` accept `from` and `until` (inclusive `YYYY-MM-DD` release dates), so an assistant can ask what a label released on one day.

### Changed

- `get_release` describes each edition's `label` and `catalog_no`: the label that issued that pressing and its catalog number.
- Requires `sonovault` ^4.2.0.

## [1.1.0] - 2026-09-14

### Added

- `get_release` accepts `edition`, rendering one edition's track numbering instead of the default consensus. Its response now also carries `editions`: the real editions behind a release, since a SonoVault release groups every edition of an album onto one record.

### Changed

- Requires `sonovault` ^4.1.0.

## [1.0.4] - 2026-09-04

### Changed

- `get_release` describes the tracklist it returns: tracks come back in playing order, each with `disc_number` and `track_number`, and a track whose position is unknown sorts last with both null.
- `search_artists` describes `wikidata_id` and `musicbrainz_id`, the identifiers for joining an artist against external datasets.
- `get_release` describes `musicbrainz_release_ids` and `musicbrainz_release_group_ids`: arrays, because a SonoVault release groups every edition of an album and each edition has its own MBID.

Both are description-only, so an assistant knows the fields exist and what the ordering means. No tool signature changed.

## [1.0.3] - 2026-09-02

### Changed

- Depends on `sonovault` ^3.0.0 (was ^1.2.0, a caret range that could never reach 2.x, so the server had been pinned to the 1.2 client for two majors). The tool surface is unchanged: this server calls none of the methods that changed, and every tool returns the same JSON it did before. What it picks up is the client's corrected response types, most visibly `Track.genre` and `Track.subgenre` as string arrays.

## [1.0.2] - 2026-07-10

### Changed

- README: setup for Cursor, VS Code, and Windsurf; example workflows; FAQ.

## [1.0.1] - 2026-07-10

### Changed

- Descriptions now lead with catalog search (tracks, artists, releases) instead of ISRC/ISWC lookup.

## [1.0.0] - 2026-07-10

### Added

- Initial release: MCP server over stdio, built on the `sonovault` SDK.
- 15 read-only tools: track search, ISRC lookup, ISWC work-code mapping (both directions), cross-platform links, bulk resolve, artists, labels, releases, genres, and catalog browse.
- API errors surface as tool errors with actionable messages (auth, paid-tier).
