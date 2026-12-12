export default function handler(req, res) {
  res.status(200).json({
    ok: true,
    service: 'B2B Data, Shopify Intel & AI Lead Enrichment API',
    version: '1.0.0',
    endpoints: [
      'GET|POST /api/shopify-intel?urls=https://www.allbirds.com',
      'GET|POST /api/shopify-products?urls=https://www.allbirds.com&maxItems=25',
      'GET|POST /api/b2b-enrich?urls=https://apify.com,https://n8n.io',
      'GET|POST /api/yc-startups?onlyHiring=true&industry=B2B&maxItems=25',
      'GET|POST /api/remote-jobs?keyword=python&maxItems=25',
      'GET|POST /api/markdown?urls=https://docs.apify.com/platform/actors&maxPages=3',
    ],
  });
}
