import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { evaluate } from "./rules.mjs";
import { generateAndProbe, resolveBin } from "./toolchain.mjs";

test("generateAndProbe preserves a CLI runtime failure", async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "lathe-toolchain-test-"));
  const binDir = path.join(temp, "bin");
  const suffix = process.platform === "win32" ? ".exe" : "";
  const latheBin = path.join(binDir, `lathe${suffix}`);
  const goBin = path.join(binDir, `go${suffix}`);
  const source = path.join(temp, "fixture.go");
  const oldPath = process.env.PATH;
  const oldFailure = process.env.LATHE_REGISTRY_TEST_FAILURE;

  try {
    await fs.mkdir(binDir);
    await fs.writeFile(source, `package main

import (
    "fmt"
    "os"
    "path/filepath"
    "strings"
)

func main() {
    executable, err := os.Executable()
    if err != nil { panic(err) }
    switch strings.TrimSuffix(filepath.Base(executable), ".exe") {
    case "lathe":
        if os.Args[1] == "init" {
            if err := os.MkdirAll(filepath.Join(os.Args[2], "cmd", "demo"), 0755); err != nil { panic(err) }
            if err := os.MkdirAll(filepath.Join(os.Args[2], "specs"), 0755); err != nil { panic(err) }
        }
    case "go":
        for i, arg := range os.Args {
            if arg == "-o" {
                data, err := os.ReadFile(executable)
                if err != nil { panic(err) }
                if err := os.WriteFile(os.Args[i+1], data, 0755); err != nil { panic(err) }
                return
            }
        }
    default:
        if os.Getenv("LATHE_REGISTRY_TEST_FAILURE") == "skill-status" {
            if os.Args[1] == "commands" {
                fmt.Println(\`{"commands":[]}\`)
                return
            }
            if os.Args[1] == "skill" && os.Args[2] == "status" {
                fmt.Fprintln(os.Stderr, "invalid-skill-name")
                os.Exit(17)
            }
            return
        }
        fmt.Fprintln(os.Stderr, "panic: catalog exploded")
        for i := 1; i <= 7; i++ {
            fmt.Fprintln(os.Stderr, "stack", i)
        }
        fmt.Fprintln(os.Stderr, "stack tail")
        os.Exit(17)
    }
}
`);
    execFileSync("go", ["build", "-o", latheBin, source]);
    await fs.copyFile(latheBin, goBin);
    process.env.PATH = `${binDir}${path.delimiter}${oldPath}`;

    assert.equal(await resolveBin("lathe", "LATHE_TEST_BIN"), latheBin);

    process.env.LATHE_REGISTRY_TEST_FAILURE = "catalog";
    const options = {
      latheBin,
      cliName: "demo",
      cliYaml: "cli:\n  name: demo\n",
      sourcesYaml: "sources: {}\n",
      workdir: path.join(temp, "work")
    };
    const probe = await generateAndProbe(options);

    assert.equal(probe.generated, true);
    assert.equal(probe.failure?.kind, "runtime");
    assert.equal(probe.failure?.stage, "commands --json");
    assert.equal(probe.failure?.exitCode, 17);
    assert.match(probe.failure?.message ?? "", /panic: catalog exploded/);
    assert.match(probe.failure?.message ?? "", /stack tail/);

    process.env.LATHE_REGISTRY_TEST_FAILURE = "skill-status";
    const status = await generateAndProbe({ ...options, workdir: path.join(temp, "status") });
    assert.equal(status.skillInstallOk, true);
    assert.equal(status.failure?.stage, "skill status --json");
    assert.equal(status.failure?.exitCode, 17);
    assert.match(status.failure?.message ?? "", /invalid-skill-name/);
  } finally {
    if (oldFailure === undefined) delete process.env.LATHE_REGISTRY_TEST_FAILURE;
    else process.env.LATHE_REGISTRY_TEST_FAILURE = oldFailure;
    process.env.PATH = oldPath;
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("runtime probe failures skip generated-artifact rules", () => {
  const evaluation = evaluate({
    mode: "preflight",
    sources: { raw: "sources: {}\n", parsed: { sources: {} } },
    cli: {},
    meta: null,
    intent: "list resources",
    probe: {
      generated: true,
      failure: { kind: "runtime", stage: "commands --json", exitCode: 17, message: "catalog exploded" }
    }
  });

  for (const id of ["G6", "G7", "G8", "G9"]) {
    assert.equal(evaluation.rules.find((rule) => rule.id === id)?.status, "skip", `${id} should be skipped`);
  }
});

test("G8 reports probe failures before preflight auth guidance", () => {
  const evaluation = evaluate({
    mode: "preflight",
    sources: { raw: "sources: {}\n", parsed: { sources: {} } },
    cli: {},
    meta: null,
    probe: { generated: true, failure: null, skillInstallOk: false, authHelpOk: false }
  });

  const g8 = evaluation.rules.find((rule) => rule.id === "G8");
  assert.equal(g8?.status, "fail");
  assert.match(g8?.detail ?? "", /skill install --dry-run/);
  assert.match(g8?.detail ?? "", /auth --help/);
});

test("G8 still rejects a gate recipe without an auth declaration", () => {
  const evaluation = evaluate({
    mode: "gate",
    sources: { raw: "sources: {}\n", parsed: { sources: {} } },
    cli: {},
    meta: {},
    probe: { generated: true, failure: null, skillInstallOk: true, authHelpOk: true }
  });

  const g8 = evaluation.rules.find((rule) => rule.id === "G8");
  assert.equal(g8?.status, "fail");
  assert.match(g8?.detail ?? "", /auth\.validate/);
});
