// Everything the site lists. Add a tool here (and to TOOLS in vite.config.js
// once it has a page).

export const SITE = {
  name: 'Indie App Tools',
  repo: 'https://github.com/yundlmn/indie-app-tools',
  // Shown on share images.
  domain: 'indieapptools.com',
};

// status: 'live' links to /<id>/, 'soon' shows as coming soon.
export const TOOLS = [
  {
    id: 'app-reveal',
    name: 'App Reveal',
    desc: 'Turn a screen recording into a 3D phone reveal video.',
    status: 'live',
  },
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
    id: 'niche-research',
    name: 'Niche Research',
    desc: 'Size up an App Store niche: who leads it, how big and fresh they are, and where there’s room.',
    status: 'soon',
  },
  {
    id: 'carousel-maker',
    name: 'Carousel Maker',
    desc: 'Instagram, LinkedIn and Threads carousels and stories for your app, from templates.',
    status: 'soon',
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
  upcoming: [{ id: 'mood-lock', name: 'Mood Lock', icon: '/about/mood-lock.png', url: 'https://moodlock.me' }],
  // Optional, by app id: a different tagline, or hide: true to leave one out.
  apps: {},
};

// The "No link handy? Try …" example in the App Store tools: an app every
// developer knows, which ranks, has plenty of reviews and clear keywords.
export const EXAMPLE = {
  id: '1234793120',
  name: 'App Store Connect',
  url: 'https://apps.apple.com/us/app/app-store-connect/id1234793120',
  country: 'us',
  keywords: ['app store connect', 'testflight', 'app analytics', 'developer'],
};
