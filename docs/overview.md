# How Fair Mines works

The game is at [mines.emilycogsdill.com](https://mines.emilycogsdill.com). No mine exists until you click. The referee then looks at every way to place mines that fits the numbers on the board, and picks one:

- If your square is clear in every layout, it opens.
- If your square is a mine in every layout, you lose.
- Otherwise you guessed. If some other square was clear in every layout, you lose, and the game names that square. If no square was, you had to guess, and yours opens.

The number of mines is unknown. You win when every hidden square is a mine in every layout.

## What is proved

The referee is written in [Rattle](https://github.com/anthropics/rattle), whose compiler builds a program only if its proofs hold. The rules above are the contract of `play` in [`referee/src/lib.rt`](../referee/src/lib.rt), stated as `Fair` in [`referee/specs/Lib.antt`](../referee/specs/Lib.antt). `play` also always ends, and never panics.

To know what is claimed, read `play`, its `Turn` type, and the first part of `specs/Lib.antt`. The compiler checks the rest, including [`proofs/`](../referee/proofs).

The proof has these limits:

- **It covers the decision.** `server/` parses requests and prints replies. It is proved memory safe, and only `test/oracle.mjs` tests what it says.
- **It says nothing of the browser or the Worker.** They are ordinary TypeScript and JavaScript.
- **It doesn't bound time or memory.** The search ends, but a rare board could take very long. The Worker restarts a container that doesn't answer.
- **It trusts what Rattle trusts.** See [Rattle's threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md). Rattle is a research preview.

## Parts

| Folder | Contents |
|---|---|
| `referee/` | The rules, the search and the proofs |
| `server/` | An HTTP server around the referee, also in Rattle |
| `image/` | A container image with that one executable and nothing else |
| `worker/` | A Cloudflare Worker that passes clicks to the container |
| `public/` | The page |
| `test/` | `oracle.mjs` compares the server with brute force. `planted.sh` plants bugs and checks that the prover refuses each. |

The referee's search is split so that its heuristics need no proof. `advice`, `ranks`, `crowded` and the hint from the Worker decide only which square to try next.

## Building

Rattle runs only on x86-64 Linux and has no official binaries, so CI does the building. The `Toolchain` workflow bootstraps the compiler from Anthropic's source, which takes about four hours, and publishes it as the release `toolchain`. The `Prove` workflow uses that compiler. On `main` it publishes the proved executable as the release `server`.

To work on a proof, check out Rattle at `../rattle-src` with the compiler at `rattle/build/rattle`, and run:

```sh
bazel run //referee:referee.dev   # lists the open goals
bazel build //server              # proves everything, and builds the executable
```

## Deploying

`./deploy.sh` downloads the proved executable from the `server` release and runs `wrangler deploy`. It needs Docker or Podman.
