'use strict';

/**
 * OpenAPI 3.1.0 specification & ChatGPT plugin manifest for Mast3kMedia.
 * Enables Custom GPTs / ChatGPT Actions and OpenAPI-compatible plugins
 * to discover and invoke every public and admin project viewing & management capability,
 * complementing the Streamable HTTP OAuth MCP Connector at `/mcp`.
 */

const SITE_ORIGIN = 'https://mast3kmedia.dk';

function buildAiPluginManifest(origin = SITE_ORIGIN) {
  return {
    schema_version: 'v1',
    name_for_human: 'Mast3kMedia Portfolio & Cases',
    name_for_model: 'mast3kmedia_portfolio',
    description_for_human: 'Udforsk, filtrér, sammenlign og administrer projekter, samlinger og visninger på Mast3kMedia.',
    description_for_model:
      'Explore, query, compare, audit, clone, batch-manage, and configure Mast3kMedia portfolio projects, curated collections, snapshots, tech-stack matrices, and timelines. Use public read endpoints without auth, or Bearer JWT / OAuth for admin control. An authenticated Streamable HTTP MCP endpoint is also available at ' +
      origin +
      '/mcp.',
    auth: {
      type: 'oauth',
      client_url: origin + '/oauth/authorize',
      scope: 'mast3kmedia.admin',
      authorization_url: origin + '/oauth/token',
      authorization_content_type: 'application/x-www-form-urlencoded',
      verification_tokens: {},
    },
    api: {
      type: 'openapi',
      url: origin + '/api/openapi.json',
    },
    mcp: {
      url: origin + '/mcp',
      transport: 'streamable-http',
      oauth_authorization_server: origin + '/.well-known/oauth-authorization-server',
    },
    logo_url: origin + '/assets/apple-touch-icon.png',
    contact_email: 'hej@mast3kmedia.dk',
    legal_info_url: origin + '/privatlivspolitik.html',
  };
}

function buildOpenApiSpec(origin = SITE_ORIGIN) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Mast3kMedia Portfolio Experience & Admin API',
      version: '2.5.0',
      description:
        'Public and admin endpoints for viewing, querying, comparing, curating, auditing, cloning, snapshotting, and configuring Mast3kMedia portfolio projects and collections.',
    },
    servers: [{ url: origin }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Admin JWT from POST /api/auth/login',
        },
      },
    },
    paths: {
      '/api/portfolio/experience': {
        get: {
          operationId: 'getPublicPortfolioExperience',
          summary: 'Get active user-facing portfolio view settings, collections, tech matrix, and timeline overview',
          responses: { '200': { description: 'Active portfolio experience payload' } },
        },
      },
      '/api/projects/query': {
        get: {
          operationId: 'queryPublicProjects',
          summary: 'Query published projects in multiple view projections (cards, spec_table, timeline, tech_matrix, executive_brief)',
          parameters: [
            { name: 'view', in: 'query', schema: { type: 'string', enum: ['cards', 'spec_table', 'timeline', 'tech_matrix', 'executive_brief'] } },
            { name: 'search', in: 'query', schema: { type: 'string' } },
            { name: 'category', in: 'query', schema: { type: 'string' } },
            { name: 'industry', in: 'query', schema: { type: 'string' } },
            { name: 'tags', in: 'query', schema: { type: 'string' }, description: 'Comma-separated tag or tech filters' },
            { name: 'tech', in: 'query', schema: { type: 'string' } },
            { name: 'year', in: 'query', schema: { type: 'integer' } },
            { name: 'collection', in: 'query', schema: { type: 'string' }, description: 'Collection slug' },
            { name: 'sort', in: 'query', schema: { type: 'string', enum: ['manual', 'year_desc', 'year_asc', 'title_asc', 'updated_desc'] } },
            { name: 'limit', in: 'query', schema: { type: 'integer' } },
          ],
          responses: { '200': { description: 'Projected portfolio view' } },
        },
      },
      '/api/projects/compare': {
        get: {
          operationId: 'comparePublicProjects',
          summary: 'Compare 2 to 5 published projects side-by-side across stack, metrics, deliverables, and timeline',
          parameters: [
            { name: 'refs', in: 'query', required: true, schema: { type: 'string' }, description: 'Comma-separated project slugs (2-5)' },
          ],
          responses: { '200': { description: 'Side-by-side comparison matrix' } },
        },
      },
      '/api/collections': {
        get: {
          operationId: 'listPublicCollections',
          summary: 'List published curated project collections',
          responses: { '200': { description: 'Published collections with hydrated projects' } },
        },
      },
      '/api/collections/{slug}': {
        get: {
          operationId: 'getPublicCollection',
          summary: 'Get a single published curated project collection by slug',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Hydrated collection' }, '404': { description: 'Not found' } },
        },
      },
      '/api/projects': {
        get: {
          operationId: 'listPublishedProjects',
          summary: 'List published portfolio projects',
          responses: { '200': { description: 'Array of published projects' } },
        },
      },
      '/api/projects/{slug}': {
        get: {
          operationId: 'getPublishedProject',
          summary: 'Get a published project and related cases by slug',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Project with related cases' }, '404': { description: 'Not found' } },
        },
      },
      '/api/admin/portfolio/experience': {
        get: {
          operationId: 'adminGetPortfolioExperience',
          summary: 'Read admin portfolio view settings and SHA-256 revision',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'Config and revision' } },
        },
        put: {
          operationId: 'adminUpdatePortfolioExperience',
          summary: 'Save admin portfolio view settings (enabled views, default view/sort, spotlight, presets, feature toggles)',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
          responses: { '200': { description: 'Updated config and revision' } },
        },
      },
      '/api/admin/portfolio/health': {
        get: {
          operationId: 'adminAuditPortfolioHealth',
          summary: 'Run portfolio readiness radar across all projects (0-100 scores, validation issues, media role coverage, orphan uploads)',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'remote', in: 'query', schema: { type: 'string', enum: ['0', '1'] } }],
          responses: { '200': { description: 'Portfolio health audit report' } },
        },
      },
      '/api/admin/collections': {
        get: {
          operationId: 'adminListCollections',
          summary: 'List all curated collections (including drafts)',
          security: [{ bearerAuth: [] }],
          responses: { '200': { description: 'All collections' } },
        },
        post: {
          operationId: 'adminCreateCollection',
          summary: 'Create a curated project collection',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
          responses: { '201': { description: 'Created collection' } },
        },
      },
      '/api/admin/collections/{ref}': {
        put: {
          operationId: 'adminUpdateCollection',
          summary: 'Update a curated project collection by id or slug',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'ref', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
          responses: { '200': { description: 'Updated collection' } },
        },
        delete: {
          operationId: 'adminDeleteCollection',
          summary: 'Delete a curated project collection',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'ref', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Deleted confirmation' } },
        },
      },
      '/api/admin/projects/{ref}/clone': {
        post: {
          operationId: 'adminCloneProject',
          summary: 'Clone an existing project as a draft template with optional field overrides',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'ref', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: false, content: { 'application/json': { schema: { type: 'object' } } } },
          responses: { '201': { description: 'Cloned draft project' } },
        },
      },
      '/api/admin/projects/batch': {
        post: {
          operationId: 'adminBatchUpdateProjects',
          summary: 'Batch-update multiple projects atomically (status, featured, category, industry, tags, tech_stack, sort_from)',
          security: [{ bearerAuth: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
          responses: { '200': { description: 'Batch update summary' } },
        },
      },
      '/api/admin/projects/{ref}/snapshots': {
        get: {
          operationId: 'adminListProjectSnapshots',
          summary: 'List revision snapshots for a project',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'ref', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Snapshot list' } },
        },
      },
      '/api/admin/snapshots/{id}/restore': {
        post: {
          operationId: 'adminRestoreProjectSnapshot',
          summary: 'Restore a project to a saved snapshot',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Restored project' } },
        },
      },
    },
  };
}

module.exports = { buildAiPluginManifest, buildOpenApiSpec };
