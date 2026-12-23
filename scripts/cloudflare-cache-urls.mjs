export const purgeUrls = (zone, pages, healthPages) => [
  ...pages.map((p) => `https://${zone}${p}`),
  ...healthPages.map((p) => `https://health.${zone}${p}`),
];
