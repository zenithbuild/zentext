/**
 * Disposable HelixDB container lifecycle for issue #41 integration tests.
 *
 * This helper starts a fresh HelixDB Enterprise dev container through the
 * local Docker-compatible runtime, waits until POST /v1/query is healthy, and
 * stops/removes the container when finished. It never mounts the repository or
 * Docker socket, and it binds only to localhost.
 */

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

import {
  Client,
  g,
  readBatch,
  SourcePredicate,
} from "@helix-db/helix-db";

export interface HelixDbContainerHandle {
  /** Reachable HTTP endpoint for the HelixDB query API. */
  url: string;
  /** Stop the container and remove it. */
  stop(): Promise<void>;
}

function exec(command: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 0, stdout, stderr });
    });
  });
}

export async function isDockerAvailable(): Promise<boolean> {
  try {
    const result = await exec("docker", ["info"]);
    return result.code === 0;
  } catch {
    return false;
  }
}

export async function startHelixDbContainer(
  options: { image?: string; port?: number; maxWaitMs?: number } = {},
): Promise<HelixDbContainerHandle> {
  const dockerAvailable = await isDockerAvailable();
  if (!dockerAvailable) {
    throw new Error(
      "Docker-compatible container runtime is not available. HelixDB integration tests require Docker, OrbStack, Podman, or an equivalent runtime.",
    );
  }

  const image = options.image ?? "ghcr.io/helixdb/enterprise-dev:latest";
  const port = options.port ?? 0;
  const hostPort = port === 0 ? pickRandomPort() : port;
  const name = `zentext-helixdb-test-${randomUUID().replace(/-/g, "")}`;
  const url = `http://127.0.0.1:${hostPort}`;

  const runResult = await exec("docker", [
    "run",
    "-d",
    "--name",
    name,
    "-p",
    `127.0.0.1:${hostPort}:8080`,
    image,
  ]);

  if (runResult.code !== 0) {
    throw new Error(
      `Failed to start HelixDB container: ${runResult.stderr || runResult.stdout}`,
    );
  }

  await waitForHelixDb(url, options.maxWaitMs ?? 60000);

  return {
    url,
    async stop() {
      await exec("docker", ["stop", "--time", "5", name]).catch(() => undefined);
      await exec("docker", ["rm", "--force", name]).catch(() => undefined);
    },
  };
}

function pickRandomPort(): number {
  // Use a high ephemeral range unlikely to collide with other tests.
  return 20000 + Math.floor(Math.random() * 30000);
}

async function waitForHelixDb(url: string, maxWaitMs: number): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  const client = new Client(url);
  const probe = readBatch()
    .varAs(
      "probe",
      g()
        .nWithLabelWhere(
          "__ContainerProbe",
          SourcePredicate.eq("x", "x"),
        )
        .count(),
    )
    .returning(["probe"]);

  let lastError: Error | undefined;
  while (Date.now() < deadline) {
    try {
      await client
        .query<{ probe: { count: number } }>()
        .dynamic(probe.toDynamicRequest())
        .send();
      return;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      await sleep(250);
    }
  }

  throw new Error(
    `HelixDB did not become reachable at ${url} within ${maxWaitMs}ms: ${lastError?.message ?? "timeout"}`,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

