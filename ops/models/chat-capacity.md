# Regular chat capacity on ARQ

On 15 December 2026 (IST) we ran six short load tests through the public
ARQ execution layer. We would plan for **10–12 people using one model each**
if demand is spread across the ten chats, or **four people comparing two
models each**. A popular model can be full while the others are idle.
These numbers describe brief conversations under a particular mix of requests.

| People | Models per person | Turns per model planned | People who received every reply | Replies / requests sent | HTTP 429 | Median reply | Slowest |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 1 | 1 | 10 | 10 / 10 | 0 | 7.21 s | 49.23 s |
| 15 | 1 | 1 | 15 | 15 / 15 | 0 | 7.37 s | 50.06 s |
| 22 | 1 | 1 | 15 | 15 / 22 | 7 | 9.94 s | 28.77 s |
| 12 | 1 | 2 | 12 | 24 / 24 | 0 | 4.79 s | 23.78 s |
| 6 | 2 | 2 | 3 | 17 / 20 | 3 | 5.32 s | 50.47 s |
| 4 | 2 | 2 | 4 | 16 / 16 | 0 | 6.35 s | 15.69 s |

## What limited the chats

Gemma and Phi each have two generation slots. Qwen processes one answer
at a time and can queue more. The other seven [Studio models](../qwen/studio/)
each have one slot. That makes 12 active generations across the ten models.
At 15 simultaneous starts, three people waited behind the first Qwen request.
The four Qwen replies took 7.37, 14.69, 21.88 and 28.85 seconds. At 22 starts
a second request to each of the seven single-slot Studio models got HTTP 429.

Four clients sent synchronized requests over HTTPS. Three ran on the same
machines that serve ARQ, so real internet latency may be higher. All public
connection limits remained enabled. In the six-person comparison, two pairs
of users shared client addresses. At four people each had their own client.
The two comparisons also used different models. HTTP 429 can indicate a
per-client limit or an occupied worker. We did not retry rejections.

## How to read the sample

Each run used short tasks such as explaining rainbows or writing a two-line
poem. Paired users sent the same topic to two models in parallel, asking one
for plain language and the other for an example. After the first reply
(both replies for a pair), a user in a two-turn run waited 3–6 seconds and
asked for an eight-word summary in the same conversation. If either first
request failed, the pair skipped both follow-ups. That accounts for the four
unsent turns in the six-person test.

Times run from submission through the last response, including queueing and
Qwen polling at 1.2 seconds, excluding receipt confirmation. Median and
nearest-rank p95 include only returned replies. Three Opus Distill replies
reached the 384-token output limit and may be incomplete. We counted these
as replies and marked them in the data. Each mix ran once. This measures
saturation for short Regular chats. It leaves sustained throughput, answer
quality, long contexts, Private mode, public inference and payment TPS untested.

## Mainnet checks

We checked 158 consecutive Category 5 certificates from
[81575](https://explorer.arq.fyi/#block/81575) through
[81732](https://explorer.arq.fyi/#block/81732), each with at least 8 of 12
votes. The 157 indexed proposal intervals averaged 4.999919 seconds and
ranged from 4.954008 to 5.045008 seconds. The interval included 69 archive
parts. The 97 returned turns produced 194 distinct receipts. Including
the [30 separate ranking requests](chat-latency.json), we checked 254
commitments in 67 blocks. Each record proves inclusion of a prompt marker
or reply commitment. Answer text and timing come from the client.

- [Run summaries and block intervals](chat-capacity.json)
- [One row per load-test request](chat-turns.csv) with relative start times,
  anonymized user numbers within each run and public receipt IDs
- [Receipt checker](verify_chat_capacity.py) for the 194 load-test events

On a certificate mirror with the same dependencies as the archive reader,
the activity index, ai_activity and merkle modules, run
`python3 -B verify_chat_capacity.py` in this directory. It checks certificates,
inclusion, model, phase and indexed timing without sending prompts.
