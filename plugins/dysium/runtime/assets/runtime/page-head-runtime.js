// What a crawler, a tab and a share card read, set from the page's own plan.
// An element the project already renders (a prerendered head) is filled, never
// doubled, so this is safe beside vite-ssg or a server head.
const put = (selector, make, attribute, value) => {
  if (value == null || value === "") return
  const found = document.head.querySelector(selector) ?? document.head.appendChild(make())
  if (attribute === "text") found.textContent = value; else found.setAttribute(attribute, value)
}
const element = (name, attributes) => () => Object.assign(document.createElement(name), attributes)
const meta = (key, name, value) => put(`meta[${key}="${name}"]`, () => { const row = document.createElement("meta"); row.setAttribute(key, name); return row }, "content", value)

// The same head as data, for a project that prerenders its pages: a crawler
// reads the built file, where nothing has been mounted yet. The address is
// absolute when the site says where it lives (SITE_URL, or Netlify's URL).
export const pageHead = (seo = {}) => {
  const env = globalThis.process?.env ?? {}, origin = typeof location === "undefined" ? env.SITE_URL || env.URL : location.origin, card = seo.openGraph ?? {}
  const absolute = (path) => path && origin ? new URL(path, origin).href : null, address = absolute(seo.canonicalPath)
  const named = { description: seo.description, robots: seo.visibility && seo.visibility !== "public" ? "noindex" : null }
  const shared = { title: card.title, description: card.description, type: card.type, url: address, site_name: card.siteName, image: absolute(card.image), "image:alt": card.imageAlt }
  return {
    title: seo.title, titleTemplate: null,
    meta: [...Object.entries(named).map(([name, content]) => ({ name, content })), ...Object.entries(shared).map(([name, content]) => ({ property: `og:${name}`, content }))].filter((row) => row.content),
    link: address ? [{ rel: "canonical", href: address }] : [],
    script: seo.structuredData ? [{ type: "application/ld+json", "data-page-head": "", innerHTML: JSON.stringify({ ...seo.structuredData, ...(address ? { url: address } : {}) }).replaceAll("<", "\\u003c") }] : [],
  }
}

export const mountPageHead = (seo) => {
  if (typeof document === "undefined" || !seo) return
  const address = new URL(seo.canonicalPath ?? location.pathname, location.origin).href, card = seo.openGraph ?? {}
  document.title = seo.title
  meta("name", "description", seo.description)
  if (seo.visibility && seo.visibility !== "public") meta("name", "robots", "noindex")
  put('link[rel="canonical"]', element("link", { rel: "canonical" }), "href", address)
  for (const [name, value] of [["title", card.title], ["description", card.description], ["type", card.type], ["url", address], ["site_name", card.siteName], ["image", card.image && new URL(card.image, location.origin).href], ["image:alt", card.imageAlt]]) meta("property", `og:${name}`, value)
  put('script[type="application/ld+json"][data-page-head]', () => { const row = element("script", { type: "application/ld+json" })(); row.dataset.pageHead = ""; return row }, "text", JSON.stringify({ ...seo.structuredData, url: address }))
}
