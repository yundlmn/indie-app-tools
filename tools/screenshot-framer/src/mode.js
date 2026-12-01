// The editor runs as Screenshot Framer (store screenshots, per device size)
// or as Carousel Maker (social posts in one format), picked by the page:
// <body data-mode="carousel">.
export const CAROUSEL = document.body.dataset.mode === 'carousel';

// Carousel formats. Instagram, Threads and LinkedIn all take 4:5 portrait
// posts; stories and reels covers are 9:16.
export const FORMATS = {
  post: { id: 'post', w: 1080, h: 1350 },
  square: { id: 'square', w: 1080, h: 1080 },
  story: { id: 'story', w: 1080, h: 1920 },
};

// Instagram allows 20 slides in a carousel; the App Store shows 10 screenshots.
export const MAX_SLIDES = CAROUSEL ? 20 : 10;
