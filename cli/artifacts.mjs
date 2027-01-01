#!/usr/bin/env node
/**
 * The Artifacts CLI. One command to connect a machine, one to give an agent a
 * canvas:
 *
 *   artifacts connect [--host <origin>] [--email <you@example.com>]
 *   artifacts mcp [--canvas <canvasId>]
 *   artifacts whoami
 *
 * `connect` emails a six-digit code, verifies it, and writes the refresh key to
 * ~/.artifacts/credentials.json (mode 600). `mcp` runs a small stdio MCP server
 * that exchanges that key for short-lived access tokens as needed and forwards
 * to the hosted Artifacts MCP endpoint, so no secret ever lands in an agent's
 * config file.
 */

import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const VERSION = "0.1.0";

function configDir() {
  return process.env.ARTIFACTS_HOME || join(homedir(), ".artifacts");
}

function credentialsPath() {
  return join(configDir(), "credentials.json");
}

function usage() {
  return [
    "Artifacts — a canvas your agents draw on, and you watch live.",
    "",
    "Usage:",
    "  artifacts connect [--host <origin>] [--email <you@example.com>]   Connect this machine once (emails you a code).",
    "  artifacts mcp [--canvas <canvasId>]                              Run the MCP server for an agent (stdio).",
    "  artifacts whoami                                                 Show the connected account.",
    "",
    "Connect once, then point your agent at `artifacts mcp --canvas <canvasId>`.",
    "The key lives in ~/.artifacts/credentials.json; the server only keeps its hash.",
  ].join("\n");
}

function parseArgs(argv) {
  const [command = "help", ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "-h" || arg === "--help") {
      flags.help = true;
      continue;
    }
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function trimSlash(host) {
  return String(host ?? "").trim().replace(/\/+$/, "");
}

async function readCredentials({ required = true } = {}) {
  let raw;
  try {
    raw = await readFile(credentialsPath(), "utf8");
  } catch {
    if (required) {
      throw new Error("Not connected yet. Run `artifacts connect --host <origin>` first.");
    }
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${credentialsPath()} is not valid JSON. Delete it and run \`artifacts connect\` again.`);
  }
}

async function saveCredentials(credentials) {
  const dir = configDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = credentialsPath();
  await writeFile(file, JSON.stringify(credentials, null, 2) + "\n", { mode: 0o600 });
  await chmod(file, 0o600);
  return file;
}

async function requestJson(url, init) {
  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new Error(`Could not reach ${url}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    throw new Error(payload?.message || `${url} answered ${response.status}${payload?.error ? ` (${payload.error})` : ""}.`);
  }
  return payload;
}

async function ask(question, rl) {
  const answer = await rl.question(question);
  return answer.trim();
}

async function connect(flags) {
  const existing = await readCredentials({ required: false });
  const rl = createInterface({ input: process.stdin, output: process.stdout });

  try {
    let host = typeof flags.host === "string" ? flags.host : existing?.host;
    if (!host) host = await ask("Artifacts host (e.g. http://localhost:5173): ", rl);
    host = trimSlash(host);
    if (!/^https?:\/\//.test(host)) {
      throw new Error("The host needs to be a full URL, like http://localhost:5173 or https://artifacts.example.com.");
    }

    let email = typeof flags.email === "string" ? flags.email : existing?.email;
    if (!email) email = await ask("Email: ", rl);
    email = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That does not look like an email address.");

    const started = await requestJson(`${host}/api/auth/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });

    let code = typeof flags.code === "string" ? flags.code : undefined;
    if (!code && started.devCode) {
      console.log(`Local development: your code is ${started.devCode}`);
      code = started.devCode;
    }
    if (!code) {
      console.log(`Sent a six-digit code to ${email}. It expires in ${Math.max(1, Math.round((started.expiresAt - Date.now()) / 60000))} minutes.`);
      code = await ask("Code: ", rl);
    }

    const verified = await requestJson(`${host}/api/auth/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, code }),
    });

    const file = await saveCredentials({
      host,
      email: verified.email,
      userId: verified.userId,
      key: verified.key,
      createdAt: new Date().toISOString(),
    });

    console.log(`\nConnected as ${verified.email}. Key saved to ${file}.`);
    console.log("Agents can use Artifacts now. On the canvas page, copy the agent command, or run:");
    console.log("  claude mcp add artifacts -- npx -y artifacts mcp --canvas <canvasId>");
  } finally {
    rl.close();
  }
}

/** The refresh key in the home dir is exchanged for a short-lived access token when needed. */
async function accessToken(credentials, { force = false } = {}) {
  if (!force && credentials.accessToken && credentials.accessExpiresAt && Date.now() < credentials.accessExpiresAt - 60_000) {
    return credentials.accessToken;
  }
  try {
    const payload = await requestJson(`${credentials.host}/api/auth/token`, {
      method: "POST",
      headers: { authorization: `Bearer ${credentials.key}` },
    });
    credentials.accessToken = payload.token;
    credentials.accessExpiresAt = payload.expiresAt;
    await saveCredentials(credentials);
    return payload.token;
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Run \`artifacts connect --host ${credentials.host}\` if the key is no longer valid.`,
    );
  }
}

async function whoami() {
  const credentials = await readCredentials();
  const token = await accessToken(credentials);
  const me = await requestJson(`${credentials.host}/api/auth/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  console.log(`${me.email} (${me.userId})`);
  console.log(`host: ${credentials.host}`);
  console.log(`key:  ${credentialsPath()}`);
}

function isAuthError(error) {
  if (!error) return false;
  if (error.code === 401 || error.status === 401) return true;
  return /401|unauthorized/i.test(error instanceof Error ? error.message : String(error));
}

/**
 * stdio MCP proxy. The agent only ever sees the tools; the access token, its
 * refresh, and the remote URL stay in here. Anything it would print goes to
 * stderr: stdout is the MCP stream.
 */
async function mcp(flags) {
  const credentials = await readCredentials();
  const canvasId = typeof flags.canvas === "string" ? flags.canvas : undefined;
  const url = new URL(canvasId ? `/mcp/${canvasId}` : "/mcp", credentials.host);

  const [{ Client }, { StreamableHTTPClientTransport }, { Server }, { StdioServerTransport }, types] = await Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
    import("@modelcontextprotocol/sdk/server/index.js"),
    import("@modelcontextprotocol/sdk/server/stdio.js"),
    import("@modelcontextprotocol/sdk/types.js"),
  ]);

  let client = null;
  let instructions;

  async function reconnect(force = false) {
    if (client) {
      try {
        await client.close();
      } catch {
        // already gone
      }
      client = null;
    }
    const token = await accessToken(credentials, { force });
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    });
    const next = new Client({ name: "artifacts", version: VERSION });
    await next.connect(transport);
    instructions ??= next.getInstructions();
    client = next;
    return next;
  }

  async function withClient(run) {
    const current = client ?? (await reconnect());
    try {
      return await run(current);
    } catch (error) {
      if (!isAuthError(error)) throw error;
      // The access token expired (or the session did): refresh once and retry.
      const fresh = await reconnect(true);
      return await run(fresh);
    }
  }

  await reconnect();
  console.error(`artifacts mcp -> ${url}${canvasId ? "" : " (no --canvas: create or connect a canvas first)"}`);

  const server = new Server(
    { name: "artifacts", version: VERSION },
    { capabilities: { tools: {} }, ...(instructions ? { instructions } : {}) },
  );

  server.setRequestHandler(types.ListToolsRequestSchema, async () => {
    const { tools } = await withClient((current) => current.listTools());
    return { tools };
  });

  server.setRequestHandler(types.CallToolRequestSchema, async (request) => {
    return await withClient((current) =>
      current.callTool({ name: request.params.name, arguments: request.params.arguments ?? {} }),
    );
  });

  await server.connect(new StdioServerTransport());
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || command === "help") {
    console.log(usage());
    return;
  }
  if (command === "connect") {
    await connect(flags);
    return;
  }
  if (command === "mcp") {
    await mcp(flags);
    return;
  }
  if (command === "whoami") {
    await whoami();
    return;
  }
  console.error(`Unknown command “${command}”.\n\n${usage()}`);
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
