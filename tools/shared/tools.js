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
    desc: 'Paste an App Store link and see where your app ranks in its category.',
    status: 'live',
  },
  {
    id: 'app-aso',
    name: 'ASO Keywords',
    desc: 'See where your app shows up in App Store search for each keyword, and who ranks above you.',
    status: 'live',
  },
  {
    id: 'review-export',
    name: 'Review Export',
    desc: 'Read, filter and download App Store reviews as CSV, across countries.',
    status: 'live',
  },
  {
    id: 'icon-maker',
    name: 'Icon Maker',
    desc: 'Design an app icon in your browser and export every size.',
    status: 'soon',
  },
  {
    id: 'screenshot-framer',
    name: 'Screenshot Framer',
    desc: 'Device frames and captions for App Store screenshots.',
    status: 'soon',
  },
];

// Your App Store developer account. `npm run apps` (also run before every
// build) fetches its apps into apps.json and their icons into public/apps/;
// the footer shows them on every page.
export const DEVELOPER = {
  id: '1886838725',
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
