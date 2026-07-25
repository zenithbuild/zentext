/**
 * Disposable HelixDB container lifecycle for benchmark harness.
 */

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

import {
  Client,
  g,
  readBatch,
  SourcePredicate,
} from "@helix-db/helix-db";

function exec(command, args) {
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

export async function isDockerAvailable() {
  try {
    const result = await exec("docker", ["info"]);
    return result.code === 0;
  } catch {
    return false;
  }
}

export async function startHelixDbContainer(
  options = {},
) {
  const dockerAvailable = await isDockerAvailable();
  if (!dockerAvailable) {
    throw new Error(
      "Docker-compatible container runtime is not available.",
    );
  }

  const image = options.image ?? "ghcr.io/helixdb/enterprise-dev:latest";
  const port = options.port ?? 0;
  const hostPort = port === 0 ? pickRandomPort() : port;
  const name = `zentext-helixdb-bench-${randomUUID().replace(/-/g, "")}`;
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

function pickRandomPort() {
  return 20000 + Math.floor(Math.random() * 30000);
}

async function waitForHelixDb(url, maxWaitMs) {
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

  let lastError;
  while (Date.now() < deadline) {
    try {
      await client
        .query()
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

