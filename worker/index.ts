import { DurableObject } from "cloudflare:workers";

const WIDTH = 9;
const SQUARES = WIDTH * WIDTH;
const EMPTY = "9".repeat(SQUARES);
const MINE_CHANCE = 0.2;

const INSTANCES = ["0", "1", "2"];
const PORT = 8080;
const IDLE_MS = 10 * 60 * 1000;
const START_ATTEMPTS = 75;
const ANSWER_MS = 10_000;

/** Runs one container, whose only program is the proved server. */
export class Referee extends DurableObject<Env> {
  private readonly container = this.ctx.container!;
  private starting: Promise<void> | undefined;
  private stopping: Promise<void> | undefined;
  private isReady = false;
  /** Counts the containers that this object has stopped, so that a late failure can't stop a newer one. */
  private generation = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    if (this.container.running) {
      void ctx.blockConcurrencyWhile(() => this.container.setInactivityTimeout(IDLE_MS));
    }
  }

  async ask(path: string): Promise<{ status: number; body: string }> {
    for (let isRetry = false; ; isRetry = true) {
      if (!this.container.running || !this.isReady) {
        this.starting ??= this.start().finally(() => (this.starting = undefined));
        await this.starting;
      }
      const generation = this.generation;
      try {
        const reply = await this.container
          .getTcpPort(PORT)
          .fetch(`http://referee${path}`, { signal: AbortSignal.timeout(ANSWER_MS) });
        return { status: reply.status, body: await reply.text() };
      } catch (error) {
        const isCurrent = generation === this.generation;
        if (isTimeout(error)) {
          // A search that runs on would hold the container. The next click gets another hint, which avoids it.
          if (isCurrent) await this.stop();
          throw error;
        }
        if (isCurrent) this.isReady = false;
        if (isRetry) throw error;
      }
    }
  }

  private async stop(): Promise<void> {
    this.generation++;
    this.isReady = false;
    this.stopping = this.container.destroy().finally(() => (this.stopping = undefined));
    await this.stopping;
  }

  private async start(): Promise<void> {
    await this.stopping;
    const image = this.container.images.base;
    // A running container outlives a deploy, and keeps its old image.
    const running = await this.container.inspect();
    if (running?.image && running.image !== image) await this.stop();

    let lastError: unknown;
    for (let attempt = 0; attempt < START_ATTEMPTS; attempt++) {
      try {
        if (!this.container.running) {
          this.container.start({ image, instance: "lite", enableInternet: false });
          await this.container.setInactivityTimeout(IDLE_MS);
        }
        const reply = await this.container
          .getTcpPort(PORT)
          .fetch("http://referee/health", { signal: AbortSignal.timeout(1000) });
        await reply.body?.cancel();
        this.isReady = reply.ok;
        if (reply.ok) return;
      } catch (error) {
        lastError = error;
      }
      await scheduler.wait(200);
    }
    throw new Error("the referee did not start", { cause: lastError });
  }
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === "TimeoutError";

const importKey = (env: Env) =>
  crypto.subtle.importKey("raw", new TextEncoder().encode(env.BOARD_KEY), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

async function sign(env: Env, board: string): Promise<string> {
  const mark = await crypto.subtle.sign("HMAC", await importKey(env), new TextEncoder().encode(board));
  return Array.from(new Uint8Array(mark), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A made-up board can take the referee very long, so it judges only boards that a game led to. */
async function isOurs(env: Env, board: string, mark: string): Promise<boolean> {
  if (board === EMPTY) return true;
  if (!/^[0-9a-f]{64}$/.test(mark)) return false;
  const bytes = Uint8Array.from(mark.match(/../g)!, (pair) => parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", await importKey(env), bytes, new TextEncoder().encode(board));
}

/** A random layout for the referee to imitate. It needn't fit the board. */
function randomHint(board: string, click: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SQUARES));
  const isFirst = board === EMPTY;
  const row = Math.floor(click / WIDTH);
  const column = click % WIDTH;
  return Array.from(bytes, (byte, i) => {
    const touches = Math.abs(Math.floor(i / WIDTH) - row) <= 1 && Math.abs((i % WIDTH) - column) <= 1;
    return !(isFirst && touches) && byte < MINE_CHANCE * 256 ? "1" : "0";
  }).join("");
}

const refuse = (status: number, error: string) => Response.json({ error }, { status });

async function ask(env: Env, instance: string, path: string): Promise<Response> {
  const started = Date.now();
  try {
    const { status, body } = await env.REFEREE.getByName(`referee-${instance}`).ask(path);
    const turn = JSON.parse(body) as { board?: string; mark?: string };
    if (turn.board) turn.mark = await sign(env, turn.board);
    return Response.json(turn, {
      status,
      headers: { "cache-control": "no-store", "server-timing": `referee;dur=${Date.now() - started}` },
    });
  } catch (error) {
    console.error("referee failed", error);
    return refuse(503, "The referee did not answer. Try that square again.");
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname !== "/api/wake" && pathname !== "/api/play") {
      return env.ASSETS.fetch(request);
    }

    const visitor = request.headers.get("cf-connecting-ip") ?? "unknown";
    const { success } = await env.LIMIT.limit({ key: visitor });
    if (!success) return refuse(429, "Too many clicks. Wait a minute and try that square again.");

    // A page keeps to one instance, so that it wakes the one it will use.
    const instance = searchParams.get("r") ?? "0";
    if (!INSTANCES.includes(instance)) return refuse(400, "bad request");
    if (pathname === "/api/wake") return ask(env, instance, "/health");

    const board = searchParams.get("board") ?? "";
    const click = Number(searchParams.get("c") || NaN);
    if (!/^[0-9]{81}$/.test(board) || !Number.isInteger(click) || click < 0 || click >= SQUARES) {
      return refuse(400, "bad request");
    }
    if (!(await isOurs(env, board, searchParams.get("mark") ?? ""))) {
      return refuse(403, "That board did not come from this game. Start a new field.");
    }
    return ask(env, instance, `/play?w=${WIDTH}&board=${board}&hint=${randomHint(board, click)}&c=${click}`);
  },
} satisfies ExportedHandler<Env>;
