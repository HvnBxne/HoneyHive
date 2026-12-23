import { pathToFileURL } from "node:url";
import path from "node:path";

async function resolveTs(specifier, context, nextResolve) {
  const candidates = [];
  if (!/\.[cm]?[jt]sx?$/.test(specifier)) {
    candidates.push(`${specifier}.ts`, `${specifier}.tsx`, `${specifier}/index.ts`);
  }
  candidates.push(specifier);
  let lastError;
  for (const candidate of candidates) {
    try {
      return await nextResolve(candidate, context);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const mapped = pathToFileURL(path.resolve(process.cwd(), "src", specifier.slice(2))).href;
    return resolveTs(mapped, context, nextResolve);
  }
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    return resolveTs(specifier, context, nextResolve);
  }
  return nextResolve(specifier, context);
}
