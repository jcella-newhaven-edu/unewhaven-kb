import { readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { preProcessFile } from "typescript";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};
// Next.js supplies "server-only" itself.
const provided = new Set(["server-only"]);

function sourceFiles(directory: string): string[] {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|mts)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : [];
  });
}

function packageName(specifier: string) {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

function importedPackages(file: string) {
  const { importedFiles } = preProcessFile(readFileSync(join(root, file), "utf8"), true, true);
  return importedFiles.map(({ fileName }) => fileName)
    .filter((specifier) => !specifier.startsWith(".") && !specifier.startsWith("@/") && !specifier.startsWith("node:"))
    .map(packageName)
    .filter((name) => !builtinModules.includes(name) && !provided.has(name));
}

describe("package.json", () => {
  it("lists every package the app imports as a dependency", () => {
    const files = [...sourceFiles("app"), ...sourceFiles("components"), ...sourceFiles("lib"), "proxy.ts"];
    const missing = files.flatMap((file) => importedPackages(file)
      .filter((name) => !(name in pkg.dependencies))
      .map((name) => `${file}: ${name}`));
    expect(missing).toEqual([]);
  });

  it("lists every package the tests and config import", () => {
    const files = [...sourceFiles("tests"), ...sourceFiles("tests-db"), "vitest.config.mts", "vitest.db.config.mts"];
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };
    const missing = files.flatMap((file) => importedPackages(file)
      .filter((name) => !(name in declared))
      .map((name) => `${file}: ${name}`));
    expect(missing).toEqual([]);
  });
});
