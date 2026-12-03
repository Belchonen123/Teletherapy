import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import vm from "node:vm";

const nodeRequire = createRequire(import.meta.url);
const repoRoot = process.cwd();
const moduleCache = new Map();

function resolveTsModule(request, parentFile) {
  if (!request.startsWith(".")) return null;
  const base = path.resolve(path.dirname(parentFile), request);
  for (const candidate of [base, `${base}.ts`, path.join(base, "index.ts")]) {
    try {
      readFileSync(candidate, "utf8");
      return candidate;
    } catch {
      // Continue trying TypeScript resolution candidates.
    }
  }
  return null;
}

function loadTsModule(filePath) {
  const absolutePath = path.resolve(repoRoot, filePath);
  if (moduleCache.has(absolutePath)) return moduleCache.get(absolutePath);

  const source = readFileSync(absolutePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: absolutePath,
  }).outputText;

  const cjsModule = { exports: {} };
  moduleCache.set(absolutePath, cjsModule.exports);

  function localRequire(request) {
    const resolvedTs = resolveTsModule(request, absolutePath);
    if (resolvedTs) return loadTsModule(resolvedTs);
    return nodeRequire(request);
  }

  const context = {
    console,
    exports: cjsModule.exports,
    module: cjsModule,
    require: localRequire,
  };
  vm.runInNewContext(transpiled, context, { filename: absolutePath });
  moduleCache.set(absolutePath, cjsModule.exports);
  return cjsModule.exports;
}

function getByPath(value, dottedPath) {
  return dottedPath.split(".").reduce((current, part) => {
    if (current === undefined || current === null) return undefined;
    if (part === "length" && Array.isArray(current)) return current.length;
    if (/^\d+$/.test(part) && Array.isArray(current)) {
      return current[Number(part)];
    }
    return current[part];
  }, value);
}

function assertEqual(fixtureName, expectedPath, actual, expected) {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(
      `${fixtureName}: ${expectedPath} expected ${expectedJson}, got ${actualJson}`,
    );
  }
}

const { parse999Acknowledgment } = loadTsModule("lib/x12/parse-999.ts");
const { parse277CAAcknowledgment } = loadTsModule("lib/x12/parse-277ca.ts");
const { parse835Report } = loadTsModule("lib/x12/parse-835.ts");

const fixturePath = path.join(
  repoRoot,
  "lib",
  "x12",
  "__fixtures__",
  "parser-regression-fixtures.json",
);
const fixtureFile = JSON.parse(readFileSync(fixturePath, "utf8"));

if (fixtureFile.syntheticOnly !== true) {
  throw new Error("X12 parser fixtures must be marked syntheticOnly: true.");
}

const parsers = {
  999: parse999Acknowledgment,
  "277ca": parse277CAAcknowledgment,
  835: parse835Report,
};

let checked = 0;
for (const fixture of fixtureFile.fixtures ?? []) {
  const parser = parsers[fixture.parser];
  if (!parser) throw new Error(`${fixture.name}: unknown parser ${fixture.parser}`);

  const normalized = parser(fixture.input);
  for (const [expectedPath, expectedValue] of Object.entries(
    fixture.expected ?? {},
  )) {
    assertEqual(
      fixture.name,
      expectedPath,
      getByPath(normalized, expectedPath),
      expectedValue,
    );
    checked += 1;
  }
}

console.log(
  `Validated ${fixtureFile.fixtures.length} synthetic X12 parser fixtures (${checked} expected fields).`,
);
