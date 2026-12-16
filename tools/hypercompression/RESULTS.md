# ARQ AHP1 benchmark · 2026-12-16 UTC

Fixed height range 1–104,923 inclusive. Last published state root 8d6ad4e3a7e700794c70b12fd9a94df9eb6c8099e53503b48f10025c283734e4. All 104,923 commits decoded and compared byte for byte in memory, zero mismatches. Of these, 104,769 also matched the published SHA-256 digest. The first 154 used original numbered files without a published archive checksum. No independent validation of consensus signatures or replay. No large archive retained. See [full counters and SHA-512](snapshot.json).

| Representation | Bytes |
|---|---:|
| One original commit per height | 27,233,347,069 |
| Zstd level 1 on concatenated batches | 27,116,307,804 |
| AHP1 with frame checksums and lengths | 25,215,828,183 |

Saved 2,017,518,886 bytes (7.41%, 1.080x). 737,625 repeated 2,400-byte sections. The ordinary Zstd baseline omits external framing. The full run used default AHP1 levels. This is an empirical result, with no claim of optimality.

Read-only streaming run with CPU quota 80% of one core, nice 19, idle I/O and memory limit 3500 MiB. Elapsed 489.908 seconds including checks and baseline. Peak RSS 1,940,552 KiB. Public proposal timestamps for heights 104,923–105,036 averaged 5.00014 s apart, maximum 5.02601 s, minimum eight listed certificate seats. These timestamps do not measure network propagation or finality latency.

## Recent blocks

[512-block sample](recent.json), 104,412–104,923. Raw 161,576,270 bytes. Default 155,690,687 bytes. Choosing the smallest frame from levels 1/3/7/12/19 reduced this to 155,686,922 bytes. All selected frames decoded and matched. A daily projection of 17,280 blocks at this mix with a cold dictionary every 512 blocks gives about 5.25 GB. Traffic and dictionary reuse can change this substantially.

## Hypothetical Bitcoin fees

Run python3 bitcoin_cost.py 25215828183. 64,656 commit/reveal pairs, estimated 6,356,457,701 virtual bytes. See [assumptions](README.md). No Bitcoin transactions made.

| sat/vB | Archive BTC | Single checkpoint sats |
|---:|---:|---:|
| 1 | 63.56457701 | 197 |
| 5 | 317.82288505 | 985 |
| 10 | 635.64577010 | 1,970 |

The [fee endpoint](https://mempool.space/api/v1/fees/recommended) showed 1 sat/vB during the test. Such a large publication could change the market. The checkpoint covers only a digest and cannot restore the contents. No settlement enforcement is implied.
