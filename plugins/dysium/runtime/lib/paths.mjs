import { dirname, resolve, relative, isAbsolute, sep } from "node:path"
import { fileURLToPath } from "node:url"

export const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
export const catalogueRoot = resolve(packageRoot, "catalogue")
export const assetRoot = resolve(packageRoot, "assets")

export const resolveProjectRoot = (value = ".") => resolve(process.cwd(), value)

export const resolveInside = (root, relativePath) => {
  const boundary = resolve(root), target = resolve(boundary, relativePath)
  const outside = relative(boundary, target)
  if (outside === ".." || outside.startsWith(`..${sep}`) || isAbsolute(outside)) {
    throw new Error(`Path escapes project root: ${relativePath}`)
  }
  return target
}
