// The product name customers see, set at build time with VITE_BRAND_NAME.
// "SEO Tracker" is a neutral placeholder: the upstream project's name and
// logo are not covered by its MIT code license, so a commercial deployment
// sets its own. Technical identifiers (the OpenSEO-Audit crawler, the MCP
// plugin) keep their names because websites and clients match on them.
export const BRAND_NAME: string =
  import.meta.env.VITE_BRAND_NAME || "SEO Tracker";
