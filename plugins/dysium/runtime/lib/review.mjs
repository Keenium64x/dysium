import { exists, readJson, writeJson, writeOnce } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region DESIGN ACCEPTANCE REVIEW
// =============================================================================

export const designReviewCheckIds = Object.freeze([
  "brandCoherence",
  "alignment",
  "hierarchy",
  "blockComposition",
  "transitions",
  "primitivePurpose",
  "responsiveComposition",
])

const reviewStatuses = new Set(["pending", "pass", "fail"])
// Every gate in the system was pass/fail, so "adequate" and "the best this
// could be" recorded identically and nothing could be repeated until it was
// good. A score with a declared minimum makes the difference recordable: the
// check passes only when the score meets the bar set for it, and a score below
// the bar leaves a finding that names what the next pass is for.
const MINIMUM_SCORE = 1
const MAXIMUM_SCORE = 5
// A check asserted without a stated bar defaults to 4: "clearly good", not
// "not broken". The default matters more than the range, because it is what a
// hurried pass inherits.
export const DEFAULT_CRITERION = 4
const verdictStatuses = new Set(["pending", "accepted", "rejected"])

export const designReviewPath = (projectRoot) => resolveInside(projectRoot, ".desyium/design-review.json")

export const buildDesignReviewDraft = ({ pages = [], surfaces = [] } = {}) => ({
  $schema: "../node_modules/@keenium86x/desyium/schema/design-review.schema.json",
  schemaVersion: 1,
  status: "candidate",
  technicalStatus: "pending",
  designStatus: "pending",
  reviewedAt: null,
  reviewedBy: null,
  evidence: {
    pages: pages.map(({ blueprint }) => blueprint.id),
    surfaces: surfaces.map((surface) => surface.id),
    technical: [],
  },
  checks: Object.fromEntries(designReviewCheckIds.map((id) => [id, { status: "pending", evidence: [], finding: null, score: null, criterion: DEFAULT_CRITERION }])),
  userVerdict: { status: "pending", feedback: [] },
})

export const validateDesignReview = (review, { requireAcceptance = false } = {}) => {
  const errors = []
  if (review?.schemaVersion !== 1) errors.push("design review: schemaVersion must be 1")
  if (!new Set(["candidate", "accepted", "rejected"]).has(review?.status)) errors.push("design review: status must be candidate, accepted, or rejected")
  if (!reviewStatuses.has(review?.technicalStatus)) errors.push("design review: technicalStatus must be pending, pass, or fail")
  if (!reviewStatuses.has(review?.designStatus)) errors.push("design review: designStatus must be pending, pass, or fail")
  if (!verdictStatuses.has(review?.userVerdict?.status)) errors.push("design review: userVerdict.status must be pending, accepted, or rejected")
  if (!Array.isArray(review?.userVerdict?.feedback)) errors.push("design review: userVerdict.feedback must be an array")
  if (!Array.isArray(review?.evidence?.technical)) errors.push("design review: evidence.technical must be an array")
  for (const id of designReviewCheckIds) {
    const check = review?.checks?.[id]
    if (!check || !reviewStatuses.has(check.status)) errors.push(`design review: ${id}.status must be pending, pass, or fail`)
    if (!Array.isArray(check?.evidence)) errors.push(`design review: ${id}.evidence must be an array`)
    if (check?.status !== "pending" && !check?.evidence?.length) errors.push(`design review: ${id} requires evidence when assessed`)
    if (check?.status !== "pending") {
      const score = check?.score
      const criterion = Number.isInteger(check?.criterion) ? check.criterion : DEFAULT_CRITERION
      if (!Number.isInteger(score) || score < MINIMUM_SCORE || score > MAXIMUM_SCORE) {
        errors.push(`design review: ${id} requires a score from ${MINIMUM_SCORE} to ${MAXIMUM_SCORE} when assessed, so "adequate" and "as good as this can be" are not recorded identically`)
      } else if (check.status === "pass" && score < criterion) {
        errors.push(`design review: ${id} scored ${score} against a criterion of ${criterion}, so it has not passed. Either improve it and score it again, or lower the criterion deliberately and say why.`)
      } else if (check.status === "fail" && score >= criterion) {
        errors.push(`design review: ${id} scored ${score} against a criterion of ${criterion}, which meets the bar, so recording it as a failure contradicts its own score`)
      }
      if (check.status === "fail" && !check?.finding) errors.push(`design review: ${id} failed, so it requires a finding naming what the next pass must change`)
    }
  }
  const allChecksPass = designReviewCheckIds.every((id) => review?.checks?.[id]?.status === "pass")
  const shouldPass = review?.technicalStatus === "pass" && allChecksPass && review?.userVerdict?.status === "accepted"
  const shouldFail = review?.technicalStatus === "fail" || designReviewCheckIds.some((id) => review?.checks?.[id]?.status === "fail") || review?.userVerdict?.status === "rejected"
  const expectedDesignStatus = shouldPass ? "pass" : shouldFail ? "fail" : "pending"
  const expectedStatus = shouldPass ? "accepted" : shouldFail ? "rejected" : "candidate"
  if (review?.designStatus !== expectedDesignStatus) errors.push(`design review: designStatus must be ${expectedDesignStatus} for the recorded evidence and user verdict`)
  if (review?.status !== expectedStatus) errors.push(`design review: status must be ${expectedStatus} for the recorded evidence and user verdict`)
  if (review?.userVerdict?.status !== "pending" && (!review?.reviewedAt || !review?.reviewedBy)) errors.push("design review: a user verdict requires reviewedAt and reviewedBy")
  if (requireAcceptance && !shouldPass) errors.push("design review: explicit user design acceptance is required")
  return errors
}

export const createDesignReview = async (projectRoot, input) => {
  const review = buildDesignReviewDraft(input)
  if (!await writeOnce(designReviewPath(projectRoot), `${JSON.stringify(review, null, 2)}\n`)) {
    throw new Error("Refusing to overwrite .desyium/design-review.json. Use review assess, technical, or verdict to evolve it.")
  }
  return review
}

export const loadDesignReview = async (projectRoot, { optional = false } = {}) => {
  const path = designReviewPath(projectRoot)
  if (!await exists(path)) {
    if (optional) return null
    throw new Error("Design review is missing. Run desyium review create.")
  }
  return readJson(path)
}

const deriveReviewStatus = (review) => {
  const anyFailure = review.technicalStatus === "fail"
    || designReviewCheckIds.some((id) => review.checks[id].status === "fail")
    || review.userVerdict.status === "rejected"
  const accepted = review.technicalStatus === "pass"
    && designReviewCheckIds.every((id) => review.checks[id].status === "pass")
    && review.userVerdict.status === "accepted"
  return {
    ...review,
    status: accepted ? "accepted" : anyFailure ? "rejected" : "candidate",
    designStatus: accepted ? "pass" : anyFailure ? "fail" : "pending",
  }
}

const saveEvolvedReview = async (projectRoot, review) => {
  const next = deriveReviewStatus(review)
  const errors = validateDesignReview(next)
  if (errors.length) throw new Error(errors.join("\n"))
  await writeJson(designReviewPath(projectRoot), next)
  return next
}

export const assessDesignReviewCheck = async (projectRoot, { id, status, evidence, finding = null, score = null, criterion = null }) => {
  if (!designReviewCheckIds.includes(id)) throw new Error(`Unknown design review check: ${id}`)
  if (!new Set(["pass", "fail"]).has(status)) throw new Error("Review assessment status must be pass or fail.")
  if (!evidence) throw new Error("Review assessment requires --evidence \"...\".")
  const review = await loadDesignReview(projectRoot)
  const bar = Number.isInteger(criterion) ? criterion : (review.checks[id]?.criterion ?? DEFAULT_CRITERION)
  if (!Number.isInteger(score)) throw new Error(`Assessing ${id} requires --score ${MINIMUM_SCORE}-${MAXIMUM_SCORE} against its criterion of ${bar}. A pass/fail alone cannot say whether this is adequate or as good as it can be.`)
  review.checks[id] = { status, evidence: [evidence], finding, score, criterion: bar }
  return saveEvolvedReview(projectRoot, review)
}

export const recordTechnicalReview = async (projectRoot, { status, evidence }) => {
  if (!new Set(["pass", "fail"]).has(status)) throw new Error("Technical review status must be pass or fail.")
  if (!evidence) throw new Error("Technical review requires --evidence \"...\".")
  const review = await loadDesignReview(projectRoot)
  review.technicalStatus = status
  review.evidence.technical = [evidence]
  return saveEvolvedReview(projectRoot, review)
}

export const recordUserVerdict = async (projectRoot, { status, reviewedBy, feedback }) => {
  if (!new Set(["accepted", "rejected"]).has(status)) throw new Error("User verdict must be accepted or rejected.")
  if (!reviewedBy) throw new Error("User verdict requires --reviewed-by \"...\".")
  const review = await loadDesignReview(projectRoot)
  review.userVerdict = { status, feedback: feedback ? [feedback] : [] }
  review.reviewedAt = new Date().toISOString()
  review.reviewedBy = reviewedBy
  return saveEvolvedReview(projectRoot, review)
}

// endregion DESIGN ACCEPTANCE REVIEW
