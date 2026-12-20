import { rename } from "node:fs/promises"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { exists, readJson, writeJson } from "./io.mjs"

// =============================================================================
// region CONFIGURATION CONTRACT
// =============================================================================

export const configName = "desyium.config.json"
export const legacyConfigName = "design-system.config.json"
export const distributionPackageName = "@keenium86x/desyium"
export const systemVersion = "0.4.1"

export const defaultConfig = {
  "$schema": `./node_modules/${distributionPackageName}/schema/desyium.schema.json`,
  schemaVersion: 1,
  systemVersion,
  framework: "vue",
  packageManager: "npm",
  aliases: { source: "@" },
  paths: {
    source: "src",
    system: "src/desyium",
    styles: "src/styles/desyium"
  },
  components: [],
  primitives: [],
  blocks: [],
  theme: null,
  themeSelection: null,
  surfaces: [],
  architecture: { id: "vue-vite", status: "ready" },
  experiences: [],
  experiencePolicy: null,
  applicationFeatures: [],
}

export const configPath = (projectRoot) => resolve(projectRoot, configName)
export const legacyConfigPath = (projectRoot) => resolve(projectRoot, legacyConfigName)

export const findConfig = async (projectRoot) => {
  if (await exists(configPath(projectRoot))) return { path: configPath(projectRoot), legacy: false }
  if (await exists(legacyConfigPath(projectRoot))) return { path: legacyConfigPath(projectRoot), legacy: true }
  return null
}

const sortedUnique = (values = []) => [...new Set(values)].sort((left, right) => left.localeCompare(right))

export const normalizeConfig = (config) => ({
  ...structuredClone(defaultConfig),
  ...config,
  "$schema": config.$schema ?? defaultConfig.$schema,
  systemVersion,
  aliases: { ...defaultConfig.aliases, ...(config.aliases ?? {}) },
  paths: { ...defaultConfig.paths, ...(config.paths ?? {}) },
  components: sortedUnique(config.components ?? []),
  primitives: sortedUnique(config.primitives ?? []),
  blocks: sortedUnique(config.blocks ?? []),
  theme: config.theme ?? null,
  themeSelection: config.themeSelection ?? null,
  surfaces: config.surfaces ?? [],
  architecture: config.architecture ?? defaultConfig.architecture,
  experiences: config.experiences ?? [],
  experiencePolicy: config.experiencePolicy ?? null,
  applicationFeatures: config.applicationFeatures ?? [],
})

export const loadConfig = async (projectRoot, { allowLegacy = false } = {}) => {
  const found = await findConfig(projectRoot)
  if (!found) throw new Error(`No ${configName}. Run desyium init first.`)
  if (found.legacy && !allowLegacy) {
    throw new Error(`Found provisional ${legacyConfigName}. Run desyium migrate before continuing.`)
  }
  return normalizeConfig(await readJson(found.path))
}

export const saveConfig = async (projectRoot, config) => writeJson(configPath(projectRoot), normalizeConfig(config))

export const createConfig = ({ packageManager = "npm", preset, profile = "vue" } = {}) => ({
  ...structuredClone(defaultConfig),
  packageManager,
  profile,
  ...(preset ? { preset } : {}),
})

export const migrateLegacyConfig = async (projectRoot) => {
  if (await exists(configPath(projectRoot))) throw new Error(`${configName} already exists.`)
  if (!await exists(legacyConfigPath(projectRoot))) throw new Error(`No ${legacyConfigName} to migrate.`)
  const legacy = await readJson(legacyConfigPath(projectRoot))
  const config = {
    ...createConfig({ packageManager: legacy.packageManager ?? "npm" }),
    ...legacy,
    "$schema": defaultConfig.$schema,
    paths: {
      ...defaultConfig.paths,
      ...legacy.paths,
      system: legacy.paths?.system === "src/design-system" ? defaultConfig.paths.system : legacy.paths?.system ?? defaultConfig.paths.system,
      styles: legacy.paths?.styles === "src/styles/design-system" ? defaultConfig.paths.styles : legacy.paths?.styles ?? defaultConfig.paths.styles,
    }
  }
  await saveConfig(projectRoot, config)
  await rename(legacyConfigPath(projectRoot), resolve(projectRoot, `${legacyConfigName}.migrated`))
  await migrateDirectory(projectRoot, legacy.paths?.system, config.paths.system)
  await migrateDirectory(projectRoot, legacy.paths?.styles, config.paths.styles)
  return config
}

const migrateDirectory = async (projectRoot, from, to) => {
  if (!from || from === to) return
  const source = resolve(projectRoot, from)
  const destination = resolve(projectRoot, to)
  if (!await exists(source) || await exists(destination)) return
  await rename(source, destination)
}

export const addSelections = (config, key, ids) => ({
  ...config,
  [key]: [...new Set([...(config[key] ?? []), ...ids])].sort(),
})

export const removeSelections = (config, key, ids) => ({
  ...config,
  [key]: (config[key] ?? []).filter((id) => !ids.includes(id)),
})

// endregion CONFIGURATION CONTRACT
