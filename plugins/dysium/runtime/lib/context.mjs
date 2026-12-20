import { exists, writeGeneratedJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"
import { resolvePrincipleContext } from "./principles.mjs"
import { selectedTerritory } from "./moodboard.mjs"

// =============================================================================
// region DESIGN CONTEXT PACKET
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export const contextPacketPath = (projectRoot, id = "project") => resolveInside(projectRoot, `.desyium/context/${id}.json`)

const requiredEvidence = (value, message) => {
  if (!value) throw new Error(message)
  return value
}

export const buildContextPacket = ({ id = "project", station, artifact, responsibility, decisions = [], constraints = [], brief, brand, moodboard, config, theme, page, intent, principles }) => {
  if (!idPattern.test(id)) throw new Error("Context packet ID must be lowercase kebab-case.")
  return {
    schemaVersion: 1,
    id,
    generatedAt: new Date().toISOString(),
    station: station ?? "page-block-architecture",
    responsibility: responsibility ?? "Restore the smallest complete context needed for the active design station.",
    projectBrief: requiredEvidence(brief, "Context packet requires a complete project brief."),
    brandAuthority: requiredEvidence(brand, "Context packet requires approved project brand authority."),
    selectedTerritory: requiredEvidence(selectedTerritory(moodboard), "Context packet requires one selected moodboard territory."),
    activeTheme: requiredEvidence(theme, "Context packet requires an active approved or acknowledged reference theme."),
    projectDesign: {
      systemVersion: config.systemVersion,
      profile: config.profile,
      preset: config.preset,
      theme: config.theme,
      components: config.components,
      primitives: config.primitives,
      blocks: config.blocks,
      surfaces: config.surfaces,
      architecture: config.architecture,
      experiences: config.experiences,
    },
    intent: intent ?? null,
    page: page ?? null,
    principles: resolvePrincipleContext({ station: station ?? "page-block-architecture", artifact: artifact ?? (page ? "page" : "theme"), responsibility, decisions, constraints }, principles),
    authority: [
      "Project brief, selected structured territory, and approved project brand authority",
      "Active complete theme",
      "Canonical Desyium CSS and registries",
      "System* public wrappers, visual recipes, executable blocks, and page blueprint",
    ],
  }
}

export const validateContextPacket = (packet) => {
  const errors = []
  if (packet?.schemaVersion !== 1) errors.push("context: schemaVersion must be 1")
  if (!idPattern.test(packet?.id ?? "")) errors.push("context: valid id is required")
  if (!packet?.projectBrief) errors.push("context: project brief is required")
  if (!packet?.brandAuthority) errors.push("context: project brand authority is required")
  if (!packet?.selectedTerritory) errors.push("context: selected moodboard territory is required")
  if (!packet?.activeTheme) errors.push("context: active theme is required")
  if (packet?.intent && !packet.intent.system?.name) errors.push("context: intent system name is required")
  if (packet?.intent && !packet.intent.planes?.domain?.docTypes?.length) errors.push("context: intent domain DocTypes are required")
  if (!packet?.principles?.systemInvariants?.length) errors.push("context: resolved principles are required")
  if (!packet?.projectDesign) errors.push("context: project design selection is required")
  return errors
}

export const saveContextPacket = async (projectRoot, packet) => {
  await writeGeneratedJson(contextPacketPath(projectRoot, packet.id), packet)
  return packet
}

// endregion DESIGN CONTEXT PACKET
