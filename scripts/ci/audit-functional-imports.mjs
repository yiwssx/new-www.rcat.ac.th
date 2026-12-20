import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { posix, relative, resolve } from "node:path";
import ts from "typescript";

const SCRIPT_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
const MAX_FILES = 2500;
const MAX_REACHABLE = 2500;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const GRAPH_ROOTS = [
  "src",
  "shared",
  "server",
  "api",
  "cloudflare/public-api/src",
  "cloudflare/public-api/test",
  "cloudflare/public-api/scripts",
  "cloudflare/web-parity",
  "scripts",
  "tests/helpers",
  "tests/functional"
];
const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
export function testLane(path) {
  if (typeof path !== "string" || !TEST_FILE.test(path)) return null;
  if (path.startsWith("tests/functional/")) return "functional";
  if (
    path.startsWith("src/test/integration/") ||
    path === "cloudflare/public-api/test/cmsMfaD1Integration.test.ts" ||
    path === "cloudflare/public-api/test/cmsUserLifecycleD1Integration.test.ts"
  )
    return "integration";
  return GRAPH_ROOTS.some((root) => path.startsWith(root + "/")) ? "unit" : null;
}

function modulePath(from, request, files) {
  if (!request.startsWith(".")) return null;
  // Vite raw imports of source still depend on the underlying exact file.
  // Unknown query/fragment conventions remain unresolved.
  const target = request.endsWith("?raw") ? request.slice(0, -4) : request;
  if (/[?#]/.test(target)) return null;
  const prefix = posix.normalize(posix.join(posix.dirname(from), target));
  if (prefix.startsWith("../") || prefix === ".." || prefix.startsWith("/")) return null;
  for (const candidate of [
    prefix,
    ...[".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"].map((ext) => prefix + ext),
    ...["/index.ts", "/index.tsx", "/index.js", "/index.jsx", "/index.mjs", "/index.cjs"].map((ext) => prefix + ext)
  ]) {
    if (files.has(candidate)) return candidate;
  }
  return null;
}

export function scanModuleImports(file, source) {
  const kind = file.endsWith(".tsx") || file.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const requests = [];
  const reasons = new Set();
  let opaqueImports = ast.parseDiagnostics?.length ?? 0;
  if (opaqueImports) reasons.add("parse-diagnostic");
  function record(value) {
    if (value && ts.isStringLiteralLike(value)) {
      requests.push(value.text);
      // Filesystem consumers can depend on arbitrary source/config paths without import edges.
      if (
        ["node:fs", "node:fs/promises", "fs", "fs/promises", "fs-extra", "glob", "fast-glob", "globby"].includes(
          value.text
        )
      )
        reasons.add("filesystem-consumer");
      if (
        [
          "node:child_process",
          "child_process",
          "node:worker_threads",
          "worker_threads",
          "node:module",
          "module",
          "typescript",
          "vite"
        ].includes(value.text)
      )
        reasons.add("external-execution-or-resolution");
    } else {
      opaqueImports += 1;
      reasons.add("dynamic-expression");
    }
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) record(node.moduleSpecifier);
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "URL") {
      // URL constructors can be assets or runtime module resolution, not necessarily network.
      if (node.arguments?.length > 1) reasons.add("url-relative-resource");
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        record(node.arguments[0]);
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
        record(node.arguments[0]);
      } else if (
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === "vi" &&
        ["mock", "doMock", "importActual", "importMock", "unmock", "doUnmock"].includes(node.expression.name.text)
      ) {
        const argument = node.arguments[0];
        // Vitest's typed vi.mock(import("./module")) is visited as a literal import below.
        if (!(argument && ts.isCallExpression(argument) && argument.expression.kind === ts.SyntaxKind.ImportKeyword))
          record(argument);
      } else if (
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.expression.kind === ts.SyntaxKind.MetaProperty &&
        ["glob", "globEager"].includes(node.expression.name.text)
      ) {
        // Vite import.meta.glob is a filesystem pattern, not an explicit import edge.
        opaqueImports += 1;
        reasons.add("filesystem-glob");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return { requests, opaqueImports, reasons: [...reasons].sort() };
}

/**
 * Diagnostic reverse import reachability only. Even a complete static graph cannot
 * prove browser behavior, runtime routing, mock effects, CSS, or auth coverage.
 * Never feed candidateSpecs into test selection or the required quality gate.
 */
export function auditSourceImportGraph(files, changedPaths, explicitOwners) {
  if (!(files instanceof Map) || files.size > MAX_FILES || !Array.isArray(changedPaths)) {
    throw new Error("Invalid or unbounded source graph");
  }
  const importers = new Map();
  const ambiguous = new Map();
  const uncertaintyCounts = new Map();
  let scanned = 0;
  for (const [file, source] of files) {
    if (
      !(file === "middleware.ts" || GRAPH_ROOTS.some((root) => file.startsWith(root + "/"))) ||
      !SCRIPT_FILE.test(file) ||
      typeof source !== "string"
    )
      continue;
    scanned += 1;
    const { requests, reasons } = scanModuleImports(file, source);
    const uncertainty = new Set(reasons);
    for (const request of requests) {
      if (!request.startsWith(".")) {
        if (/^(?:[@~]\/|#|src\/|\/)/.test(request)) uncertainty.add("repository-alias");
        continue;
      }
      const dependency = modulePath(file, request, files);
      if (!dependency) {
        uncertainty.add("unresolved-relative");
        continue;
      }
      if (!importers.has(dependency)) importers.set(dependency, new Set());
      importers.get(dependency).add(file);
    }
    if (uncertainty.size) {
      ambiguous.set(file, [...uncertainty].sort());
      for (const reason of uncertainty) uncertaintyCounts.set(reason, (uncertaintyCounts.get(reason) ?? 0) + 1);
    }
  }

  const visited = new Set();
  const queue = [...changedPaths];
  for (const file of queue) {
    if (!files.has(file)) throw new Error("Missing changed file in graph: " + file);
  }
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (visited.has(current)) continue;
    visited.add(current);
    if (visited.size > MAX_REACHABLE) throw new Error("Source graph exceeds audited limit");
    for (const importer of importers.get(current) ?? []) {
      if (!visited.has(importer)) queue.push(importer);
    }
  }
  const owners = [...visited].filter((path) => Object.hasOwn(explicitOwners, path)).sort();
  const testCandidates = [...visited].filter((path) => testLane(path)).sort();
  const candidateSpecs = [
    ...new Set([
      ...owners.flatMap((path) => explicitOwners[path]),
      ...testCandidates.filter((path) => testLane(path) === "functional")
    ])
  ].sort();
  const inventory = [...files.keys()].filter((path) => testLane(path));
  const counts = Object.fromEntries(
    ["unit", "integration", "functional"].map((lane) => [
      lane,
      inventory.filter((path) => testLane(path) === lane).length
    ])
  );
  const opaqueReachable = [...visited].filter((path) => ambiguous.has(path)).sort();
  return {
    scanned,
    reached: visited.size,
    ownerAnchors: owners,
    candidateSpecs,
    candidateUnitTests: testCandidates.filter((path) => testLane(path) === "unit"),
    candidateIntegrationTests: testCandidates.filter((path) => testLane(path) === "integration"),
    inventory: counts,
    opaqueGlobalCount: ambiguous.size,
    opaqueModules: [...ambiguous.keys()].sort(),
    uncertaintyCounts: Object.fromEntries([...uncertaintyCounts].sort(([a], [b]) => a.localeCompare(b))),
    uncertaintyExamples: [...ambiguous].sort(([a], [b]) => a.localeCompare(b)).slice(0, 12),
    opaqueReachable: opaqueReachable.slice(0, 12),
    opaqueCount: opaqueReachable.length,
    // A graph is advisory even when every relative import resolves.
    safeToSkipFullE2E: false
  };
}

export function formatSourceGraphAudit(audit) {
  return [
    "#### Static source import reachability (diagnostic; no E2E selection)",
    "",
    "- Scanned source modules: " + audit.scanned,
    "- Reachable changed sources/importers: " + audit.reached,
    "- Manually reviewed owner anchors reachable: " + audit.ownerAnchors.length,
    "- Potential browser specs (not exhaustive): " + audit.candidateSpecs.length,
    "- Modules containing opaque/dynamic/unresolved imports: " + audit.opaqueCount,
    "- Full browser suite remains required; static imports do not establish route, test, CSS or runtime coverage.",
    ...(audit.opaqueReachable.length
      ? ["- Example ambiguous modules: " + audit.opaqueReachable.map((path) => "`" + path + "`").join(", ")]
      : []),
    ""
  ].join("\n");
}

export function loadSourceModules(root = process.cwd(), { includeTests = false } = {}) {
  const modules = new Map();
  let totalBytes = 0;
  const stack = (includeTests ? GRAPH_ROOTS : ["src"]).map((directory) => resolve(root, directory));
  while (stack.length) {
    const directory = stack.pop();
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || ["node_modules", "dist", ".git"].includes(entry.name)) continue;
      const full = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (
        entry.isFile() &&
        SCRIPT_FILE.test(entry.name) &&
        (includeTests || !TEST_FILE.test(entry.name)) &&
        !/\.d\.[jt]sx?$/.test(entry.name)
      ) {
        const path = relative(root, full).replaceAll("\\", "/");
        if (modules.size >= MAX_FILES) throw new Error("Source module budget exceeded");
        const stat = lstatSync(full);
        if (!stat.isFile()) continue;
        totalBytes += stat.size;
        if (stat.size > MAX_FILE_BYTES || totalBytes > MAX_TOTAL_BYTES)
          throw new Error("Source graph byte budget exceeded");
        modules.set(path, readFileSync(full, "utf8"));
      }
    }
  }
  if (includeTests) {
    const middleware = resolve(root, "middleware.ts");
    const stat = lstatSync(middleware, { throwIfNoEntry: false });
    if (stat?.isFile() && !stat.isSymbolicLink()) {
      if (modules.size >= MAX_FILES || stat.size > MAX_FILE_BYTES || totalBytes + stat.size > MAX_TOTAL_BYTES)
        throw new Error("Source graph budget exceeded");
      modules.set("middleware.ts", readFileSync(middleware, "utf8"));
    }
  }
  return modules;
}
