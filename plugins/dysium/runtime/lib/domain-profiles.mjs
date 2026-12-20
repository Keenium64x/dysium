// =============================================================================
// region STOCK OPERATIONS DOMAIN PROFILE
// =============================================================================

const field = (fieldname, label, fieldtype = "Data", options = undefined, extra = {}) => ({
  fieldname,
  label,
  fieldtype,
  ...(options ? { options } : {}),
  ...extra,
})

const permissions = (writeRoles = ["System Manager"]) => writeRoles.map((role) => ({
  role,
  read: 1,
  write: 1,
  create: 1,
  delete: 0,
  export: 1,
  report: 1,
}))

const contract = (name, purpose, fields, validation, options = {}) => ({
  name,
  purpose,
  exposure: options.exposure ?? "workflow",
  source: "stock-operations-profile",
  controllerRequired: true,
  permissionsRequired: true,
  fields,
  permissions: options.istable ? [] : permissions(options.roles),
  testsRequired: validation.backendUnitTests,
  ...options,
})

const setupOwned = {
  mutationPolicy: {
    owner: "setup-command-service",
    flag: "allow_setup_command",
    createThroughOwner: true,
    updateThroughOwner: true,
    retirement: "deactivate",
  },
}

const stockDocTypes = (noun, validation) => {
  const item = `${noun} Item`
  const category = `${noun} Category`
  const supplier = `${noun} Supplier`
  const supplierPack = `${noun} Supplier Pack`
  const recipe = `${noun} Recipe`
  const recipeIngredient = `${noun} Recipe Ingredient`
  const movement = `${noun} Movement`
  const priceHistory = `${noun} Price History`
  const reconciliation = `${noun} Reconciliation`
  const reconciliationLine = `${noun} Reconciliation Line`
  const sale = `${noun} POS Sale`
  const saleLine = `${noun} POS Sale Line`
  const production = `${noun} Chef Production`
  const operator = `${noun} Operator`
  const operatorSession = `${noun} Operator Session`
  const setupCommand = `${noun} Setup Command`
  const room = `${noun} Room`

  return [
    contract(category, "Own the manager-maintained item category hierarchy.", [
      field("category_name", "Category Name", "Data", undefined, { reqd: 1, unique: 1, in_list_view: 1 }),
      field("parent_category", "Parent Category", "Link", category),
      field("is_active", "Is Active", "Check", undefined, { default: "1" }),
    ], validation, { autoname: "field:category_name", ...setupOwned }),
    contract(item, "Own item identity and selling configuration while stock quantity remains ledger-derived.", [
      field("item_name", "Item Name", "Data", undefined, { reqd: 1, in_list_view: 1 }),
      field("barcode", "Barcode", "Data", undefined, { unique: 1, in_list_view: 1 }),
      field("is_custom_barcode", "Is Custom Barcode", "Check"),
      field("brand", "Brand"),
      field("package_description", "Package Description"),
      field("description", "Description", "Small Text"),
      field("product_data_source", "Product Data Source", "Select", "Manual\nOpen Food Facts", { default: "Manual" }),
      field("source_product_url", "Source Product URL", "Data", undefined, { read_only: 1 }),
      field("category", "Category", "Link", category, { in_list_view: 1 }),
      field("base_uom", "Base UOM", "Select", "Unit\nBottle\nCan\nBag\nKilogram\nGram\nLitre\nMillilitre\nPack\nCase\nPortion", { reqd: 1 }),
      field("selling_price", "Selling Price", "Currency"),
      field("reorder_level", "Reorder Level", "Float"),
      field("image", "Image", "Attach Image"),
      field("supplier_packs", "Supplier Packs", "Table", supplierPack),
      field("is_active", "Is Active", "Check", undefined, { default: "1", in_list_view: 1 }),
    ], validation, { autoname: "field:item_name", track_changes: 1, ...setupOwned }),
    contract(supplier, "Own supplier identity and contact details.", [
      field("supplier_name", "Supplier Name", "Data", undefined, { reqd: 1, unique: 1, in_list_view: 1 }),
      field("contact_person", "Contact Person"),
      field("email", "Email", "Data", undefined, { options: "Email" }),
      field("phone", "Phone"),
      field("is_active", "Is Active", "Check", undefined, { default: "1" }),
    ], validation, { autoname: "field:supplier_name", ...setupOwned }),
    contract(supplierPack, "Describe a real supplier pack, conversion quantity, and current purchase price.", [
      field("supplier", "Supplier", "Link", supplier, { reqd: 1, in_list_view: 1 }),
      field("purchase_uom", "Purchase UOM", "Data", undefined, { reqd: 1, in_list_view: 1 }),
      field("pack_size", "Units Per Pack", "Float", undefined, { reqd: 1, in_list_view: 1 }),
      field("purchase_price", "Purchase Price", "Currency", undefined, { in_list_view: 1 }),
      field("is_preferred", "Is Preferred", "Check"),
    ], validation, { istable: 1, exposure: "child-table" }),
    contract(recipe, "Own a meal definition and its ingredient bill of materials.", [
      field("recipe_name", "Recipe Name", "Data", undefined, { reqd: 1, unique: 1, in_list_view: 1 }),
      field("category", "Category"),
      field("serves", "Reference Portions", "Float", undefined, { reqd: 1 }),
      field("ingredients", "Ingredients", "Table", recipeIngredient, { reqd: 1 }),
      field("is_active", "Is Active", "Check", undefined, { default: "1" }),
    ], validation, { autoname: "field:recipe_name", track_changes: 1, ...setupOwned }),
    contract(recipeIngredient, "Declare one stock item quantity consumed by the recipe reference portions.", [
      field("stock_item", "Stock Item", "Link", item, { reqd: 1, in_list_view: 1 }),
      field("quantity", "Quantity", "Float", undefined, { reqd: 1, in_list_view: 1 }),
      field("uom", "UOM", "Data", undefined, { reqd: 1, in_list_view: 1 }),
    ], validation, { istable: 1, exposure: "child-table" }),
    contract(movement, "Append one immutable stock delta and resulting balance with actor and source attribution.", [
      field("idempotency_key", "Idempotency Key", "Data", undefined, { reqd: 1, unique: 1 }),
      field("stock_item", "Stock Item", "Link", item, { reqd: 1, in_list_view: 1 }),
      field("posting_time", "Posting Time", "Datetime", undefined, { reqd: 1, in_list_view: 1 }),
      field("movement_type", "Movement Type", "Select", "Opening\nReconciliation\nPOS Sale\nChef Production\nManager Adjustment", { reqd: 1, in_list_view: 1 }),
      field("quantity_delta", "Quantity Delta", "Float", undefined, { reqd: 1, in_list_view: 1 }),
      field("resulting_quantity", "Resulting Quantity", "Float", undefined, { reqd: 1, read_only: 1 }),
      field("actor", "Actor", "Link", operator, { reqd: 1, in_list_view: 1 }),
      field("source_doctype", "Source DocType", "Link", "DocType"),
      field("source_name", "Source Name", "Dynamic Link", "source_doctype"),
      field("guest_reference", "Guest Reference"),
      field("guest_name", "Guest Name"),
      field("room", "Room", "Link", room),
      field("note", "Note", "Small Text"),
    ], validation, { exposure: "hidden-admin", track_changes: 1 }),
    contract(priceHistory, "Append one immutable selling-price or supplier-pack-price change with actor and source attribution.", [
      field("idempotency_key", "Idempotency Key", "Data", undefined, { reqd: 1, unique: 1 }),
      field("stock_item", "Stock Item", "Link", item, { reqd: 1, in_list_view: 1 }),
      field("posting_time", "Posting Time", "Datetime", undefined, { reqd: 1, in_list_view: 1 }),
      field("price_type", "Price Type", "Select", "Selling Price\nSupplier Pack Price\nValuation Pack", { reqd: 1, in_list_view: 1 }),
      field("old_price", "Old Price", "Currency", undefined, { read_only: 1 }),
      field("new_price", "New Price", "Currency", undefined, { reqd: 1, read_only: 1 }),
      field("supplier", "Supplier", "Link", supplier),
      field("purchase_uom", "Purchase UOM", "Data"),
      field("pack_size", "Units Per Pack", "Float", undefined, { read_only: 1 }),
      field("actor", "Actor", "Link", operator, { reqd: 1, in_list_view: 1 }),
      field("source_doctype", "Source DocType", "Link", "DocType", { reqd: 1 }),
      field("source_name", "Source Name", "Dynamic Link", "source_doctype", { reqd: 1 }),
      field("note", "Note", "Small Text"),
    ], validation, { exposure: "hidden-admin", track_changes: 1 }),
    contract(reconciliation, "Submit one physical stock count and create variance movements as its only stock-entry truth.", [
      field("command_id", "Command ID", "Data", undefined, { reqd: 1, hidden: 1 }),
      field("request_fingerprint", "Request Fingerprint", "Data", undefined, { reqd: 1, hidden: 1, read_only: 1 }),
      field("posting_time", "Posting Time", "Datetime", undefined, { reqd: 1 }),
      field("actor", "Actor", "Link", operator, { reqd: 1 }),
      field("lines", "Counted Stock", "Table", reconciliationLine, { reqd: 1 }),
      field("notes", "Notes", "Small Text"),
    ], validation, { autoname: "field:command_id", is_submittable: 1, track_changes: 1 }),
    contract(reconciliationLine, "Capture expected, counted, and derived variance quantities for one item.", [
      field("stock_item", "Stock Item", "Link", item, { reqd: 1, in_list_view: 1 }),
      field("expected_quantity", "Expected Quantity", "Float", undefined, { read_only: 1, in_list_view: 1 }),
      field("counted_quantity", "Counted Quantity", "Float", undefined, { reqd: 1, in_list_view: 1 }),
      field("variance_quantity", "Variance Quantity", "Float", undefined, { read_only: 1, in_list_view: 1 }),
      field("uom", "UOM", "Data", undefined, { read_only: 1, in_list_view: 1 }),
    ], validation, { istable: 1, exposure: "child-table" }),
    contract(sale, "Submit a guest-attributed POS sale and create one negative stock movement per line.", [
      field("command_id", "Command ID", "Data", undefined, { reqd: 1, hidden: 1 }),
      field("request_fingerprint", "Request Fingerprint", "Data", undefined, { reqd: 1, hidden: 1, read_only: 1 }),
      field("posting_time", "Posting Time", "Datetime", undefined, { reqd: 1 }),
      field("actor", "Actor", "Link", operator, { reqd: 1 }),
      field("guest_reference", "Guest Reference", "Data", undefined, { reqd: 1 }),
      field("guest_name", "Guest Name", "Data", undefined, { reqd: 1 }),
      field("room", "Room", "Link", room),
      field("lines", "Sale Items", "Table", saleLine, { reqd: 1 }),
      field("total", "Total", "Currency", undefined, { read_only: 1 }),
    ], validation, { autoname: "field:command_id", is_submittable: 1, track_changes: 1 }),
    contract(saleLine, "Capture one sold item, quantity, rate snapshot, and derived amount.", [
      field("stock_item", "Stock Item", "Link", item, { reqd: 1, in_list_view: 1 }),
      field("quantity", "Quantity", "Float", undefined, { reqd: 1, in_list_view: 1 }),
      field("rate", "Rate", "Currency", undefined, { reqd: 1, read_only: 1, in_list_view: 1 }),
      field("amount", "Amount", "Currency", undefined, { read_only: 1, in_list_view: 1 }),
    ], validation, { istable: 1, exposure: "child-table" }),
    contract(production, "Submit actual meal production and create BOM-derived ingredient movements.", [
      field("command_id", "Command ID", "Data", undefined, { reqd: 1, hidden: 1 }),
      field("request_fingerprint", "Request Fingerprint", "Data", undefined, { reqd: 1, hidden: 1, read_only: 1 }),
      field("posting_time", "Posting Time", "Datetime", undefined, { reqd: 1 }),
      field("recipe", "Recipe", "Link", recipe, { reqd: 1, in_list_view: 1 }),
      field("portions", "Portions Made", "Float", undefined, { reqd: 1, in_list_view: 1 }),
      field("actor", "Actor", "Link", operator, { reqd: 1, in_list_view: 1 }),
      field("notes", "Notes", "Small Text"),
    ], validation, { autoname: "field:command_id", is_submittable: 1, track_changes: 1 }),
    contract(operator, "Own named in-app operators, role mode, PIN hash, and inactivity timeout policy.", [
      field("display_name", "Display Name", "Data", undefined, { reqd: 1, in_list_view: 1 }),
      field("operator_role", "Operator Role", "Select", "POS\nChef\nManager", { reqd: 1, in_list_view: 1 }),
      field("new_pin", "New PIN", "Password"),
      field("pin_hash", "PIN Hash", "Data", undefined, { reqd: 1, hidden: 1 }),
      field("timeout_seconds", "Timeout Seconds", "Int", undefined, { reqd: 1 }),
      field("is_active", "Is Active", "Check", undefined, { default: "1", in_list_view: 1 }),
    ], validation, { autoname: "hash", exposure: "manager-setup", track_changes: 1, ...setupOwned }),
	    contract(operatorSession, "Own immutable sign-in audit records with hashed in-app session tokens, role snapshots, expiry, activity, logout, and revocation.", [
	      field("token_hash", "Token Hash", "Data", undefined, { reqd: 1, unique: 1, hidden: 1 }),
	      field("operator", "Operator", "Link", operator, { reqd: 1, in_list_view: 1 }),
	      field("operator_role", "Operator Role", "Select", "POS\nChef\nManager", { reqd: 1, in_list_view: 1 }),
	      field("signed_in_at", "Signed In At", "Datetime", undefined, { reqd: 1, in_list_view: 1, read_only: 1 }),
	      field("expires_at", "Expires At", "Datetime", undefined, { reqd: 1, in_list_view: 1 }),
	      field("last_activity", "Last Activity", "Datetime", undefined, { reqd: 1 }),
	      field("is_revoked", "Is Revoked", "Check", undefined, { default: "0", in_list_view: 1 }),
	      field("signed_out_at", "Signed Out At", "Datetime", undefined, { read_only: 1 }),
    ], validation, {
      autoname: "hash",
      exposure: "hidden-admin",
      mutationPolicy: {
        owner: "operator-authentication-service",
        flag: "allow_operator_session",
        createThroughOwner: true,
        immutableAudit: true,
      },
    }),
	    contract(setupCommand, "Deduplicate one manager setup mutation and retain its normalized request, secret-safe field changes, fingerprint, and result.", [
      field("command_id", "Command ID", "Data", undefined, { reqd: 1, hidden: 1 }),
      field("request_fingerprint", "Request Fingerprint", "Data", undefined, { reqd: 1, hidden: 1, read_only: 1 }),
      field("posting_time", "Posting Time", "Datetime", undefined, { reqd: 1, in_list_view: 1 }),
      field("actor", "Actor", "Link", operator, { reqd: 1, in_list_view: 1 }),
      field("target_doctype", "Target DocType", "Link", "DocType", { reqd: 1, in_list_view: 1 }),
      field("target_name", "Target Name", "Dynamic Link", "target_doctype", { reqd: 1, in_list_view: 1 }),
	      field("action", "Action", "Select", "created\nupdated", { reqd: 1, in_list_view: 1 }),
	      field("request_json", "Request JSON", "Code", undefined, { reqd: 1, hidden: 1, read_only: 1 }),
	      field("changes_json", "Changes JSON", "Code", undefined, { reqd: 1, read_only: 1 }),
	      field("result_json", "Result JSON", "Code", undefined, { reqd: 1, hidden: 1, read_only: 1 }),
    ], validation, {
      autoname: "field:command_id",
      exposure: "hidden-admin",
      track_changes: 1,
      mutationPolicy: {
        owner: "setup-command-service",
        flag: "allow_setup_command",
        createThroughOwner: true,
        immutableAudit: true,
      },
    }),
    contract(room, "Own stable lodge room identity used to attribute current guests and sales.", [
      field("room_name", "Room Name", "Data", undefined, { reqd: 1, unique: 1, in_list_view: 1 }),
      field("external_reference", "External Reference", "Data", undefined, { unique: 1 }),
      field("is_active", "Is Active", "Check", undefined, { default: "1", in_list_view: 1 }),
    ], validation, { autoname: "field:room_name", ...setupOwned }),
  ]
}

const stockUseCases = () => [
  { id: "scan-item", actor: "POS operator", job: "Resolve a known barcode or prepare a reviewed item draft.", controls: ["Barcode"], outputs: ["Matched item", "New item suggestion"] },
  { id: "post-sale", actor: "POS operator", job: "Post a current guest sale.", controls: ["Operator session", "Guest", "Cart"], outputs: ["Submitted sale", "Stock movements", "Total"] },
  { id: "post-chef-production", actor: "Chef", job: "Record meals actually made.", controls: ["Operator session", "Recipe", "Portions"], outputs: ["Submitted production", "Ingredient movements"] },
  { id: "reconcile-stock", actor: "Manager", job: "Record physical counts as stock truth.", controls: ["Operator session", "Counted items"], outputs: ["Submitted reconciliation", "Variance movements", "Current balances"] },
  { id: "plan-buying", actor: "Manager", job: "Calculate speculative supplier packs from recipes and current stock.", controls: ["Recipes and quantities"], outputs: ["Ingredient requirements", "Supplier pack quantities"] },
  { id: "manage-setup", actor: "Manager", job: "Maintain items, packs, suppliers, recipes, rooms, and operators.", controls: ["Setup record"], outputs: ["Validated configuration", "Audit change"] },
]

const stockServices = (noun, useCases) => [
  ["stock bootstrap service", "Return only the catalogue, balances, recipes, and setup options allowed for the authenticated role.", false],
  ["stock ledger service", "Derive manager-visible on-hand quantity, replacement unit cost, estimated stock value, reorder state, configuration gaps, and filtered movement history.", false],
  ["barcode lookup service", "Resolve the local catalogue first, then use an isolated optional public registry adapter to return a reviewable draft or a typed fallback without creating an item or changing stock.", false],
	["barcode item confirmation service", "Create one manager-confirmed catalogue item from reviewed scan data through the audited setup command without receiving stock.", true],
	  ["operator authentication service", "Verify the selected operator PIN and issue a role-specific expiring session.", true],
	  ["operator logout service", "Revoke the current operator session token.", true],
	  ["operator audit log service", "Return a manager-only timeline of sign-ins, submitted POS, chef and reconciliation commands, secret-safe setup changes, and stock movements attributed to named operators.", false],
  ["POS sale posting service", "Deduplicate a client command, derive configured item prices, and submit a guest sale through immutable negative stock movements.", true],
  ["chef production posting service", "Deduplicate a client command, expand portions through the authoritative BOM, and post ingredient movements.", true],
  ["stock reconciliation service", "Deduplicate a client command, derive expected balances, and post one variance movement per changed item.", true],
	  ["buying plan service", "Calculate recipe demand, subtract ledger stock, round shortfalls to supplier packs, and total estimated purchase cost.", false],
	  ["setup command service", "Deduplicate and create or update manager-owned stock configuration through an explicit field allowlist, retaining a secret-safe readable diff and appending price history when prices change.", true],
  ["current guest adapter service", "Read current guest stays from the configured external reservation owner.", false],
].map(([name, purpose, ownsStateTransition]) => ({
  name: `${noun} ${name}`,
  purpose,
  endpoint: `${noun} ${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
  whitelisted: true,
  ownsValidation: true,
  ownsStateTransition,
  input: ["normalized client command", "operator session when the workflow changes state"],
  output: ["role-scoped workflow projection", "standardized error state"],
  permissions: ["Guest"],
  usedBy: useCases.filter((useCase) => {
    const token = name.split(" ")[0].toLowerCase()
    return useCase.id.includes(token) || name.includes("bootstrap") || (name.includes("guest") && useCase.id === "post-sale")
  }).map((useCase) => useCase.id),
}))

export const resolveDomainProfile = ({ text, kind, noun, validation }) => {
  if (kind !== "operations") return null
  const stockSignals = ["stock", "inventory", "barcode", "reconciliation", "supplier pack", "recipe bom"]
  if (!stockSignals.some((signal) => text.includes(signal))) return null
  const useCases = stockUseCases()
  return {
    id: "stock-operations",
    docTypeContracts: stockDocTypes(noun, validation),
    useCases,
    serviceContracts: stockServices(noun, useCases),
    invariants: [
      "Stock on hand is derived from immutable movements, never edited directly on the item.",
      "Reconciliation is the stock-entry source of truth and posts only the difference between expected and counted quantity.",
      "POS sales and chef production post negative movements through the same stock movement station.",
      "Every movement records the acting operator and its source document.",
      "Every operator sign-in creates an immutable session audit record with explicit sign-in, activity, expiry, logout, and revocation state; raw session tokens are never stored.",
      "Every state-changing public service validates an unexpired role-specific operator session.",
      "Every retryable state-changing command has a stable command ID and rejects reuse with a changed normalized payload.",
      "Protected values such as sale prices, totals, balances, variances, and BOM consumption are derived from authoritative backend records.",
      "Stock value is an estimated replacement value derived from the preferred supplier pack; missing costs remain explicit unknowns rather than zero.",
      "Selling-price and supplier-pack-price changes append immutable actor-attributed price history without changing stock quantity.",
      "Every manager setup command retains a normalized readable field diff while PINs and other secrets remain redacted.",
      "Manager-owned categories, items, suppliers, recipes, rooms, and operators can only be created or changed through the audited setup command service.",
      "Setup-owned records are retired through audited inactive state changes rather than deletion so historical attribution remains resolvable.",
      "Bootstrap and command responses expose only the projection required by the authenticated role.",
      "Buying plans are speculative and never mutate stock.",
      "Barcode resolution checks the local catalogue first; external registry matches remain unpersisted review drafts, and unavailable, not-found, or custom-code outcomes remain explicit without changing stock.",
      "A scanned item enters the catalogue only through a manager-confirmed idempotent command; catalogue creation never receives stock.",
      "External guest stays remain read-only and sales retain an attribution snapshot.",
    ],
  }
}

// endregion STOCK OPERATIONS DOMAIN PROFILE
