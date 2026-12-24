import { Container, getContainer } from "@cloudflare/containers";

export class Referee extends Container {
  defaultPort = 8080;
  sleepAfter = "10m";
  enableInternet = false;
}

interface Env {
  REFEREE: DurableObjectNamespace<Referee>;
  ASSETS: Fetcher;
}

const WIDTH = 9;
const SQUARES = WIDTH * WIDTH;
const MINE_CHANCE = 0.2;
const INSTANCES = 3;
const TIMEOUT_MS = 25_000;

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
    const reply = await getContainer(env.REFEREE, name).fetch(
      new Request(`http://referee${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) }),
    );
    return new Response(await reply.text(), {
      status: reply.status,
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
    const click = Number(url.searchParams.get("c") ?? NaN);
    if (!/^[0-9]{81}$/.test(board) || !Number.isInteger(click) || click < 0 || click >= SQUARES) {
      return Response.json({ error: "bad request" }, { status: 400 });
    }
    return ask(env, `/play?w=${WIDTH}&board=${board}&hint=${randomHint(board, click)}&c=${click}`);
  },
} satisfies ExportedHandler<Env>;
