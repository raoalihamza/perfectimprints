import { defineConfig } from 'sanity';
import { structureTool } from 'sanity/structure';
import { visionTool } from '@sanity/vision';
import { schemaTypes } from './schemas';
import { deskStructure } from './desk-structure';
import { generateWithAi } from './actions/generate-with-ai';
import { generateSchemaWithAi } from './actions/generate-schema-with-ai';
import { generateBlogWithAi, regenerateBlogWithAi } from './actions/generate-blog-with-ai';
import { generateBlogImageWithAi } from './actions/generate-blog-image-with-ai';
import { changeBlogImageWithInstruction, newBlogImageWithInstruction } from './actions/blog-image-instruction';
import { withPublishDateStamp } from './actions/stamp-publish-date';
import { generateVideoWithAi } from './actions/generate-video-with-ai';
import { generatePageWithAi } from './actions/generate-page-with-ai';
import { generateLandingWithAi } from './actions/generate-landing-with-ai';
import { generateProductWithAi } from './actions/generate-product-with-ai';
import { generateCatalogWithAi } from './actions/generate-catalog-with-ai';
import { generatePortfolioWithAi } from './actions/generate-portfolio-with-ai';
import { pushCategoryTool } from './tools/push-category-tool';
import { siteRefreshTool } from './tools/site-refresh-tool';
import { bulkImportTool } from './tools/bulk-import-tool';
import { blogTopicsTool } from './tools/blog-topics-tool';
import { searchHistoryTool } from './tools/search-history-tool';
import { projectId, dataset, apiVersion } from './env';

export default defineConfig({
  name: 'perfectimprints',
  title: 'Perfect Imprints',
  projectId,
  dataset,
  // Obfuscated admin path (M5-506) — light bot/scanner noise reduction, NOT a
  // security boundary (Sanity auth still gates access). Must match the route
  // folder app/admin3773752 and the ChromeGate check.
  basePath: '/admin3773752',
  plugins: [
    structureTool({ structure: deskStructure }),
    visionTool({ defaultApiVersion: apiVersion }),
  ],
  // Top-level Studio tools (separate tabs, not under any document):
  //  • "Push to Sanity" (M5-504) — take over any baked category page.
  //  • "Site Refresh" (2026-06-30) — trigger / watch / cancel the data-refresh
  //    GitHub Actions workflows (weekly scrapes + monthly full rebuild).
  //  • "Bulk Upload" (P2-CP-003) — import/update Product Pages from a CSV/Excel
  //    spreadsheet (dry-run preview → drafts).
  //  • "Blog Topics" (AUTO-110) — the blog opportunity pool from Search
  //    Console with the cannibalization guard, the negative keyword screen and
  //    a generate-draft button per topic. Nothing in it runs on its own.
  //  • "Search History" (SEARCH-400): what visitors typed into the site's
  //    search box, the searches that found nothing first. Read only.
  tools: (prev) => [...prev, pushCategoryTool, siteRefreshTool, bulkImportTool, blogTopicsTool, searchHistoryTool],
  schema: {
    types: schemaTypes,
  },
  document: {
    // Per-type AI document actions: "Generate with AI" on customCategory (M5-505),
    // "Generate schema with AI" on customSchema (Task C-2), "Generate Blog with
    // AI" on blogPost (P2-AI-002), "Generate Video Details with AI" on video
    // (P2-AI-003), "Generate Page with AI" on page (P2-AI-004), "Generate
    // Landing Page with AI" on landingPage (P2-AI-005), "Generate Product
    // Details with AI" on productPage (P2-CP follow-up), "Generate Catalog
    // Page with AI" on catalogPage (P2-CAT-004).
    // blogPost (AUTO-116): two buttons, "Generate Blog with AI" (fills empty
    // fields only) and "Regenerate Blog with AI" (replaces, after confirming),
    // and Publish wrapped so an empty publish date is stamped with the moment
    // of publishing instead of the moment of generation.
    actions: (prev, context) => {
      if (context.schemaType === 'customCategory') return [...prev, generateWithAi];
      if (context.schemaType === 'customSchema') return [...prev, generateSchemaWithAi];
      if (context.schemaType === 'blogPost') {
        return [
          ...prev.map((a) => (a.action === 'publish' ? withPublishDateStamp(a) : a)),
          generateBlogWithAi,
          regenerateBlogWithAi,
          // AUTO-202: "Generate header image" / "Generate another header image".
          generateBlogImageWithAi,
          // AUTO-220: Patrick's own instruction for the header image, "Change
          // this header picture" and "New header picture". (The AUTO-209
          // "Redraw title" button is gone: the image model draws the title
          // now, so a changed title means a new picture.)
          changeBlogImageWithInstruction,
          newBlogImageWithInstruction,
        ];
      }
      if (context.schemaType === 'video') return [...prev, generateVideoWithAi];
      if (context.schemaType === 'page') return [...prev, generatePageWithAi];
      if (context.schemaType === 'landingPage') return [...prev, generateLandingWithAi];
      if (context.schemaType === 'productPage') return [...prev, generateProductWithAi];
      if (context.schemaType === 'catalogPage') return [...prev, generateCatalogWithAi];
      if (context.schemaType === 'portfolioItem') return [...prev, generatePortfolioWithAi];
      return prev;
    },
  },
});
