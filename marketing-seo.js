// SEO for the Framer marketing pages shown at stackedchat.io (see marketingPage in server.js).
// Framer's own page settings can't be set from code, so the titles, descriptions, share image and icons are
// written here, on the way through. Edit the copy in PAGES. Titles stay under ~60 characters, descriptions
// under ~155, so search results don't cut them off.
const SITE = 'Stacked Chat';
const IMAGE = '/manage/assets/og-stacked-chat.png'; // 1200x630, made from brand/og-image.html
const IMAGE_ALT = 'Stacked Chat: your team\'s questions, answered in seconds. £45 per venue, unlimited staff.';

const PAGES = {
  '/': {
    title: 'Stacked Chat | The AI staff app for UK hospitality teams',
    description: 'Your team asks, Stacked Chat answers from your own handbooks, with the source. Plus checklists, updates and training. £45 per venue, unlimited staff.',
  },
  '/features': {
    title: 'Features | Stacked Chat for hospitality teams',
    description: 'Answers from your own documents, allergen-safe replies, checklists with reminders, updates with read receipts, training and insights, on every phone.',
  },
  '/pricing': {
    title: 'Pricing | Stacked Chat: £45 per venue, unlimited staff',
    description: '£45 per venue a month, £39 from 5 venues, £79 for a large venue. Unlimited staff, no per-head fees. 30-day free trial, no card. Prices exclude VAT.',
  },
  '/faq': {
    title: 'FAQ | Stacked Chat questions, answered',
    description: 'How Stacked Chat works: where answers come from, allergens, other languages, signing in, pricing, the free trial and how your data is kept private.',
  },
  '/about': {
    title: 'About | Stacked Chat, built by Stacked for hospitality',
    description: 'Stacked Chat is built by Stacked, an operator community for UK hospitality, so every team member has the answers they need on shift.',
  },
  '/contact': {
    title: 'Contact us | Stacked Chat',
    description: 'Questions about Stacked Chat, a demo or your account? Email hello@wearestacked.io and a real person will get back to you.',
  },
  '/security': {
    title: 'Security and privacy | Stacked Chat',
    description: 'How Stacked Chat keeps your knowledge safe: private to your company, never used to train AI models, and you control who sees what.',
  },
  '/privacy': { title: 'Privacy policy | Stacked Chat', description: 'What personal data Stacked Chat collects, why, who we share it with, how long we keep it and your rights.' },
  '/terms': { title: 'Terms of service | Stacked Chat', description: 'The terms for businesses using Stacked Chat: the free trial, prices, payment, cancelling, your content and AI answers.' },
  '/cookies': { title: 'Cookie policy | Stacked Chat', description: 'The small number of cookies and similar technologies Stacked Chat and this website use, and how to manage them.' },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Set <meta {attr}="{key}" content="..."> whether or not the page already has it. */
function setMeta(html, attr, key, value) {
  const tag = `<meta ${attr}="${key}" content="${esc(value)}">`;
  const re = new RegExp(`<meta\\s+${attr}="${reEsc(key)}"\\s+content="[^"]*"\\s*/?>`, 'gi');
  if (re.test(html)) { let first = true; return html.replace(re, () => (first ? ((first = false), tag) : '')); }
  return html.replace(/<\/head>/i, `${tag}</head>`);
}

function jsonLd(origin) {
  const org = { '@type': 'Organization', name: 'Stacked Technologies Limited', url: 'https://www.wearestacked.io', email: 'hello@wearestacked.io' };
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE,
    url: origin + '/',
    image: origin + IMAGE,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, iOS, Android',
    description: PAGES['/'].description,
    offers: { '@type': 'Offer', price: '45.00', priceCurrency: 'GBP', description: 'Per venue per month, excluding VAT. 30-day free trial.' },
    publisher: org,
  };
}

/** Rewrites a Framer page's head for stackedchat.io. `path` is the request path. */
function applySeo(html, path, origin) {
  const p = (String(path).split(/[?#]/)[0].replace(/\/+$/, '') || '/');
  const page = PAGES[p];
  if (page) {
    html = html.replace(/<title>[^<]*<\/title>/i, `<title>${esc(page.title)}</title>`);
    html = setMeta(html, 'name', 'description', page.description);
    html = setMeta(html, 'property', 'og:title', page.title);
    html = setMeta(html, 'property', 'og:description', page.description);
    html = setMeta(html, 'name', 'twitter:title', page.title);
    html = setMeta(html, 'name', 'twitter:description', page.description);
  }
  html = setMeta(html, 'property', 'og:site_name', SITE);
  html = setMeta(html, 'property', 'og:locale', 'en_GB');
  html = setMeta(html, 'property', 'og:image', origin + IMAGE);
  html = setMeta(html, 'property', 'og:image:width', '1200');
  html = setMeta(html, 'property', 'og:image:height', '630');
  html = setMeta(html, 'property', 'og:image:alt', IMAGE_ALT);
  html = setMeta(html, 'name', 'twitter:card', 'summary_large_image');
  html = setMeta(html, 'name', 'twitter:image', origin + IMAGE);
  html = setMeta(html, 'name', 'theme-color', '#2A1D6B');
  // Framer's default icons, swapped for the Stacked Chat ones
  html = html.replace(/<link[^>]*rel="(?:icon|apple-touch-icon|shortcut icon)"[^>]*>/gi, '');
  html = html.replace(/<\/head>/i, '<link rel="icon" type="image/svg+xml" href="/manage/assets/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/manage/assets/favicon-32.png"><link rel="apple-touch-icon" href="/manage/assets/apple-touch-icon.png"></head>');
  // Framer's own script sets the tab title back to its page setting ("My Framer Site") once the page has
  // loaded, and again when it swaps pages without a reload. Keep each page's title as set here.
  const titles = Object.fromEntries(Object.entries(PAGES).map(([k, v]) => [k, v.title]));
  html = html.replace(/<\/head>/i, `<script>(function(){var T=${JSON.stringify(titles).replace(/</g, '\\u003c')};function f(){var p=location.pathname.replace(/\\/+$/,'')||'/';var t=T[p];if(t&&document.title!==t)document.title=t}f();new MutationObserver(f).observe(document.head,{subtree:true,childList:true,characterData:true});addEventListener('popstate',f)})()</script></head>`);
  if (p === '/' && !html.includes('"SoftwareApplication"')) {
    html = html.replace(/<\/head>/i, `<script type="application/ld+json">${JSON.stringify(jsonLd(origin)).replace(/</g, '\\u003c')}</script></head>`);
  }
  return html;
}

module.exports = { applySeo, PAGES };
