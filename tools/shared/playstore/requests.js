// The requests that read Google Play: the same ones its own website makes.
// Used by the site's relay (functions/api/play/) and by the command-line
// tool, which can ask Google Play directly. Each returns [url, fetch init].
import { CHART_BODY } from './chart-request.js';

const BATCH = 'https://play.google.com/_/PlayStoreUi/data/batchexecute';
const FORM = { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' };

export const CHARTS = { free: 'topselling_free', paid: 'topselling_paid', grossing: 'topgrossing' };
export const CHART_SIZE = 200;
export const REVIEW_SORT = { helpful: 1, newest: 2, rating: 3 };
export const REVIEWS_PER_PAGE = 100;

export const appRequest = (app, hl, gl) => [`https://play.google.com/store/apps/details?${new URLSearchParams({ id: app, hl, gl })}`, {}];

export const searchRequest = (term, hl, gl) => [`https://play.google.com/store/search?${new URLSearchParams({ c: 'apps', q: term, hl, gl })}`, {}];

// collection: topselling_free | topselling_paid | topgrossing; category: e.g. HEALTH_AND_FITNESS, APPLICATION, GAME.
export const chartRequest = (collection, category, hl, gl) => [
  `${BATCH}?rpcids=vyAe2&source-path=%2Fstore%2Fapps&hl=${hl}&gl=${gl}&rt=c`,
  { method: 'POST', headers: FORM, body: CHART_BODY.replace('__NUM__', CHART_SIZE).replace('__COLLECTION__', collection).replace('__CATEGORY__', category) },
];

export function reviewsRequest(app, hl, gl, sort = REVIEW_SORT.newest, token = null) {
  const inner = JSON.stringify([null, null, [2, sort, [REVIEWS_PER_PAGE, null, token], null, []], [app, 7]]);
  return [
    `${BATCH}?rpcids=UsvDTd&hl=${hl}&gl=${gl}&rt=c`,
    { method: 'POST', headers: FORM, body: new URLSearchParams({ 'f.req': JSON.stringify([[['UsvDTd', inner, null, 'generic']]]) }).toString() },
  ];
}
