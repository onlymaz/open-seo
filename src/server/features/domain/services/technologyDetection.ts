type DetectedTechnology = { name: string; category: string };

type Signature = DetectedTechnology & {
  /** Matched against the page's tags and inline scripts, never its text. */
  html?: RegExp;
  /** Response header that must exist, or match. */
  header?: [name: string, value?: RegExp];
};

const SIGNATURES: Signature[] = [
  // Website builders and content systems
  {
    category: "Website builder",
    name: "WordPress",
    html: /\/wp-(?:content|includes)\/|name=["']generator["'] content=["']WordPress/i,
  },
  {
    category: "Website builder",
    name: "Shopify",
    html: /cdn\.shopify\.com|\/cdn\/shop\//i,
    header: ["x-shopid"],
  },
  {
    category: "Website builder",
    name: "Wix",
    html: /static\.(?:wixstatic|parastorage)\.com/i,
    header: ["x-wix-request-id"],
  },
  {
    category: "Website builder",
    name: "Squarespace",
    html: /(?:static1|assets)\.squarespace\.com/i,
    header: ["server", /squarespace/i],
  },
  {
    category: "Website builder",
    name: "Webflow",
    html: /data-wf-(?:site|page)=|content=["']Webflow["']/i,
  },
  {
    category: "Website builder",
    name: "Framer",
    html: /framerusercontent\.com/i,
  },
  {
    category: "Website builder",
    name: "Ghost",
    html: /content=["']Ghost [\d.]+["']/i,
  },
  {
    category: "Website builder",
    name: "Drupal",
    html: /\/sites\/default\/files\/|content=["']Drupal /i,
    header: ["x-generator", /drupal/i],
  },
  { category: "Website builder", name: "Joomla", html: /content=["']Joomla!/i },
  {
    category: "Website builder",
    name: "HubSpot CMS",
    html: /content=["']HubSpot["']/i,
  },
  // Shops
  {
    category: "Online shop",
    name: "WooCommerce",
    html: /\/plugins\/woocommerce\//i,
  },
  {
    category: "Online shop",
    name: "Magento",
    html: /Magento_|\/static\/version\d+\/frontend\//,
    header: ["x-magento-vary"],
  },
  {
    category: "Online shop",
    name: "PrestaShop",
    html: /content=["']PrestaShop["']/i,
  },
  {
    category: "Online shop",
    name: "BigCommerce",
    html: /cdn\d+\.bigcommerce\.com/i,
  },
  // SEO and page plugins
  { category: "SEO plugin", name: "Yoast SEO", html: /yoast-schema-graph/i },
  { category: "SEO plugin", name: "Rank Math", html: /rank-math-schema/i },
  {
    category: "Page builder",
    name: "Elementor",
    html: /\/plugins\/elementor\//i,
  },
  // Frameworks and libraries
  {
    category: "Framework",
    name: "Next.js",
    html: /\/_next\/static\//,
    header: ["x-powered-by", /next\.js/i],
  },
  { category: "Framework", name: "Nuxt", html: /\/_nuxt\// },
  { category: "Framework", name: "Gatsby", html: /id=["']___gatsby["']/ },
  {
    category: "Framework",
    name: "Astro",
    html: /content=["']Astro v|\/_astro\//i,
  },
  { category: "Framework", name: "SvelteKit", html: /\/_app\/immutable\// },
  { category: "Framework", name: "Angular", html: /\sng-version=/ },
  { category: "Framework", name: "PHP", header: ["x-powered-by", /php/i] },
  {
    category: "Framework",
    name: "ASP.NET",
    header: ["x-powered-by", /asp\.net/i],
  },
  {
    category: "Library",
    name: "jQuery",
    html: /jquery(?:[.-][\d.]+)?(?:\.slim)?(?:\.min)?\.js/i,
  },
  {
    category: "Library",
    name: "Bootstrap",
    html: /bootstrap(?:[.-][\d.]+)?(?:\.bundle)?(?:\.min)?\.(?:css|js)/i,
  },
  // Tracking and marketing
  {
    category: "Analytics",
    name: "Google Tag Manager",
    html: /googletagmanager\.com\/(?:gtm\.js|ns\.html)/i,
  },
  {
    category: "Analytics",
    name: "Google Analytics",
    html: /googletagmanager\.com\/gtag\/js\?id=G-|google-analytics\.com\//i,
  },
  {
    category: "Analytics",
    name: "Microsoft Clarity",
    html: /clarity\.ms\/tag/i,
  },
  { category: "Analytics", name: "Hotjar", html: /static\.hotjar\.com/i },
  { category: "Analytics", name: "Plausible", html: /plausible\.io\/js/i },
  {
    category: "Advertising",
    name: "Meta Pixel",
    html: /connect\.facebook\.net\/[^"']*fbevents\.js/i,
  },
  {
    category: "Advertising",
    name: "Google Ads",
    html: /gtag\/js\?id=AW-|googleadservices\.com/i,
  },
  {
    category: "Advertising",
    name: "Google AdSense",
    html: /pagead2\.googlesyndication\.com/i,
  },
  {
    category: "Marketing",
    name: "HubSpot",
    html: /js(?:-[a-z0-9]+)?\.hs-scripts\.com/i,
  },
  {
    category: "Marketing",
    name: "Mailchimp",
    html: /chimpstatic\.com|list-manage\.com/i,
  },
  { category: "Live chat", name: "Intercom", html: /widget\.intercom\.io/i },
  { category: "Live chat", name: "Zendesk", html: /static\.zdassets\.com/i },
  { category: "Live chat", name: "Crisp", html: /client\.crisp\.chat/i },
  { category: "Live chat", name: "Tawk.to", html: /embed\.tawk\.to/i },
  {
    category: "Cookie banner",
    name: "Cookiebot",
    html: /consent\.cookiebot\.com/i,
  },
  { category: "Cookie banner", name: "OneTrust", html: /cdn\.cookielaw\.org/i },
  { category: "Payments", name: "Stripe", html: /js\.stripe\.com/i },
  { category: "Payments", name: "PayPal", html: /paypal\.com\/sdk\/js/i },
  {
    category: "Fonts",
    name: "Google Fonts",
    html: /fonts\.(?:googleapis|gstatic)\.com/i,
  },
  // Hosting and servers
  {
    category: "Hosting",
    name: "Cloudflare",
    header: ["server", /^cloudflare$/i],
  },
  { category: "Hosting", name: "Vercel", header: ["server", /^vercel$/i] },
  { category: "Hosting", name: "Netlify", header: ["server", /^netlify$/i] },
  {
    category: "Hosting",
    name: "GitHub Pages",
    header: ["server", /^github\.com$/i],
  },
  { category: "Hosting", name: "Amazon CloudFront", header: ["x-amz-cf-id"] },
  { category: "Hosting", name: "Akamai", header: ["server", /akamai/i] },
  { category: "Web server", name: "nginx", header: ["server", /nginx/i] },
  { category: "Web server", name: "Apache", header: ["server", /^apache/i] },
  {
    category: "Web server",
    name: "LiteSpeed",
    header: ["server", /litespeed/i],
  },
  {
    category: "Web server",
    name: "Microsoft IIS",
    header: ["server", /microsoft-iis/i],
  },
];

/** The page's scripts and tags, so prose that only mentions a tool is ignored. */
function extractMarkup(html: string): string {
  return (
    html
      .replaceAll(/<!--[\s\S]*?-->/g, "")
      .match(/<script\b[\s\S]*?<\/script>|<[a-z][^>]*>/gi)
      ?.join("\n") ?? ""
  );
}

/**
 * Names what a page visibly runs on. Finding nothing means no known signature
 * was present, not that the site uses none of these.
 */
export function detectTechnologies(
  html: string,
  headers: Headers,
): DetectedTechnology[] {
  const markup = extractMarkup(html);
  return SIGNATURES.filter((signature) => {
    if (signature.html?.test(markup)) return true;
    if (!signature.header) return false;
    const [name, pattern] = signature.header;
    const value = headers.get(name);
    return value !== null && (pattern?.test(value) ?? true);
  }).map(({ name, category }) => ({ name, category }));
}
