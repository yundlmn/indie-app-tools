// Everything the site lists. Add a tool here (and to TOOLS in vite.config.js
// once it has a page).

export const SITE = {
  name: 'Indie App Tools',
  repo: 'https://github.com/yundlmn/indie-app-tools',
  // Shown on share images.
  domain: 'indieapptools.com',
};

// status: 'live' links to /<id>/, 'soon' shows as coming soon. The order is
// the header's and the home page's: store data and research first, then the
// tools that make things.
export const TOOLS = [
  {
    id: 'app-ranking',
    name: 'App Ranking',
    desc: 'Paste an App Store or Google Play link, see where your app ranks in its category, and get notified when it moves.',
    status: 'live',
  },
  {
    id: 'app-aso',
    name: 'ASO Keywords',
    desc: 'See where your app shows up in App Store and Google Play search for each keyword, and who ranks above you.',
    status: 'live',
  },
  {
    id: 'review-export',
    name: 'Review Export',
    desc: 'Read, filter and download App Store and Google Play reviews as CSV, across countries and languages.',
    status: 'live',
  },
  {
    id: 'niche-research',
    name: 'Niche Research',
    desc: 'Size up an App Store or Google Play niche before you build: who leads it, how big and fresh they are, and how much room there is.',
    status: 'live',
  },
  {
    id: 'app-reveal',
    name: 'App Reveal',
    desc: 'Turn a screen recording into a 3D phone reveal video.',
    status: 'live',
  },
  {
    id: 'icon-maker',
    name: 'Icon Maker',
    desc: 'Design an app icon in your browser and export every size.',
    status: 'live',
  },
  {
    id: 'screenshot-framer',
    name: 'Screenshot Framer',
    desc: 'App Store and Google Play screenshots with captions and device frames, every size in one zip.',
    status: 'live',
  },
  {
    id: 'carousel-maker',
    name: 'Carousel Maker',
    desc: 'Instagram, LinkedIn and Threads carousels for your app: text slides, screenshots in device frames, stickers. PNGs or a PDF.',
    status: 'live',
  },
];

// Your App Store developer account. `npm run apps` (also run before every
// build) fetches its apps into apps.json and their icons into public/apps/;
// the footer shows them on every page.
export const DEVELOPER = {
  id: '1886838725',
  // Shown on the site (the App Store account says "Yulii Nudelman").
  name: 'Julius Nudelman',
  linkedin: 'https://www.linkedin.com/in/julius-nudelman/',
  threads: 'https://www.threads.com/@yu.ndlmn',
  // Apps announced on the about page before they're on the App Store
  // (icons live in public/about/: public/apps/ is rewritten by `npm run apps`).
  upcoming: [],
  // Optional, by app id: a different tagline, or hide: true to leave one out.
  apps: {},
  // The order the apps are shown in, by app id (Mood Lock, Oleksa, STATOK);
  // apps not listed follow, in the App Store's order.
  order: ['6761787657', '6760923007', '6770952176'],
};

// The "No link handy? Try …" example in the store tools: a well-known app on
// both stores that ranks, has plenty of reviews and clear keywords.
export const EXAMPLE = {
  id: '570060128',
  name: 'Duolingo',
  url: 'https://apps.apple.com/us/app/duolingo-learn-languages/id570060128',
  country: 'us',
  keywords: ['learn spanish', 'language learning', 'learn english', 'duolingo'],
};

// The same app on Google Play, so switching stores shows the same example.
export const EXAMPLE_PLAY = {
  id: 'com.duolingo',
  name: 'Duolingo',
  url: 'https://play.google.com/store/apps/details?id=com.duolingo',
  country: 'us',
  keywords: EXAMPLE.keywords,
};
