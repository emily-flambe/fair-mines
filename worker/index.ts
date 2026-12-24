import { DurableObject } from "cloudflare:workers";

const WIDTH = 9;
const SQUARES = WIDTH * WIDTH;
const MINE_CHANCE = 0.2;

const INSTANCES = 3;
const PORT = 8080;
const IDLE_MS = 10 * 60 * 1000;
const START_ATTEMPTS = 75;
const ANSWER_MS = 10_000;

/** Runs one container, whose only program is the proved server. */
export class Referee extends DurableObject<Env> {
  private starting: Promise<void> | undefined;
  private isReady = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container!;
    if (container.running) {
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(IDLE_MS));
    }
  }

  async ask(path: string): Promise<{ status: number; body: string }> {
    const container = this.ctx.container!;
    if (!container.running || !this.isReady) {
      this.starting ??= this.start().finally(() => (this.starting = undefined));
      await this.starting;
    }
    try {
      const reply = await container
        .getTcpPort(PORT)
        .fetch(`http://referee${path}`, { signal: AbortSignal.timeout(ANSWER_MS) });
      return { status: reply.status, body: await reply.text() };
    } catch (error) {
      // A search that runs on would hold the container. The next try gets another hint, which avoids it.
      this.isReady = false;
      await container.destroy("the referee did not answer");
      throw error;
    }
  }

  private async start(): Promise<void> {
    const container = this.ctx.container!;
    this.isReady = false;
    let lastError: unknown;
    for (let attempt = 0; attempt < START_ATTEMPTS; attempt++) {
      try {
        if (!container.running) {
          container.start({ image: container.images.base, instance: "lite", enableInternet: false });
          await container.setInactivityTimeout(IDLE_MS);
        }
        const reply = await container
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

/** A random layout for the referee to imitate. It needn't fit the board. */
function randomHint(board: string, click: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SQUARES));
  const isFirst = !/[0-8]/.test(board);
  const row = Math.floor(click / WIDTH);
  const column = click % WIDTH;
  return Array.from(bytes, (byte, i) => {
    const touches = Math.abs(Math.floor(i / WIDTH) - row) <= 1 && Math.abs((i % WIDTH) - column) <= 1;
    return !(isFirst && touches) && byte < MINE_CHANCE * 256 ? "1" : "0";
  }).join("");
}

async function ask(env: Env, path: string): Promise<Response> {
  const name = `referee-${Math.floor(Math.random() * INSTANCES)}`;
  const started = Date.now();
  try {
    const { status, body } = await env.REFEREE.getByName(name).ask(path);
    return new Response(body, {
      status,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "server-timing": `referee;dur=${Date.now() - started}`,
      },
    });
  } catch (error) {
    console.error("referee failed", error);
    return Response.json({ error: "The referee did not answer. Try that square again." }, { status: 503 });
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/wake") {
      return ask(env, "/health");
    }
    if (url.pathname !== "/api/play") {
      return env.ASSETS.fetch(request);
    }
    const board = url.searchParams.get("board") ?? "";
    const click = Number(url.searchParams.get("c") || NaN);
    if (!/^[0-9]{81}$/.test(board) || !Number.isInteger(click) || click < 0 || click >= SQUARES) {
      return Response.json({ error: "bad request" }, { status: 400 });
    }
    return ask(env, `/play?w=${WIDTH}&board=${board}&hint=${randomHint(board, click)}&c=${click}`);
  },
} satisfies ExportedHandler<Env>;
