import { Express, Request, Response, NextFunction } from 'express';
import swaggerUi from 'swagger-ui-express';
import crypto from 'crypto';

const obituaryDetailProperties = {
  firstName: { type: 'string' },
  middleName: { type: 'string' },
  surname: { type: 'string' },
  otherNames: { type: 'string' },
  dateOfBirth: { type: 'string', format: 'date', nullable: true },
  dateOfDeath: { type: 'string', format: 'date', nullable: true },
  placeOfBirth: { type: 'string' },
  lastResidentialAddress: { type: 'string' },
  fatherName: { type: 'string' },
  motherName: { type: 'string' },
  maritalStatus: { type: 'string' },
  spouseName: { type: 'string' },
  brothersNames: { type: 'string' },
  sistersNames: { type: 'string' },
  fatherInLawName: { type: 'string' },
  motherInLawName: { type: 'string' },
  sonsNames: { type: 'string' },
  daughtersNames: { type: 'string' },
  sonsInLawNames: { type: 'string' },
  daughtersInLawNames: { type: 'string' },
  grandchildrenNames: { type: 'string' },
  occupations: { type: 'string' },
  hobbiesInterests: { type: 'string' },
  communityActivities: { type: 'string' },
  otherDetails: { type: 'string' },
  lifeStory: { type: 'string' },
};

export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'OORUM URAVUM — Tamil News Platform API',
    version: '1.0.0',
    description: 'REST API for the Tamil news CMS platform, including content management, frontend authentication, video publishing, notifications, feeds, sitemap data, and visitor statistics.',
  },
  servers: [
    { url: '/api', description: 'API base path' },
  ],
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              details: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
            },
          },
        },
      },
      PaginatedResponse: {
        type: 'object',
        properties: {
          data: { type: 'array', items: {} },
          total: { type: 'integer' },
          page: { type: 'integer' },
          pageSize: { type: 'integer' },
          totalPages: { type: 'integer' },
        },
      },
      Article: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          slug: { type: 'string' },
          content: { type: 'string' },
          excerpt: { type: 'string', nullable: true },
          status: { type: 'string', enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'] },
          isBreaking: { type: 'boolean' },
          featuredImage: { type: 'string', nullable: true },
          publishedAt: { type: 'string', format: 'date-time', nullable: true },
          updatedAt: { type: 'string', format: 'date-time' },
          author: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' } } },
          category: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' } } },
          tags: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' } } } },
        },
      },
      Category: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          slug: { type: 'string' },
          description: { type: 'string', nullable: true },
          iconUrl: { type: 'string', nullable: true, description: 'Uploaded icon path, e.g. /uploads/icons/<uuid>.png' },
          iconKey: { type: 'string', nullable: true, description: 'Built-in icon key — see GET /categories/meta/icons' },
          parentId: { type: 'string', nullable: true },
          children: { type: 'array', items: { $ref: '#/components/schemas/Category' } },
        },
      },
      Tag: {
        type: 'object',
        properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' } },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          email: { type: 'string' },
          name: { type: 'string' },
          role: { type: 'string', enum: ['ADMIN', 'EDITOR', 'AUTHOR'] },
          slug: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Media: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          filename: { type: 'string' },
          originalUrl: { type: 'string' },
          thumbnailUrl: { type: 'string', nullable: true },
          mediumUrl: { type: 'string', nullable: true },
          largeUrl: { type: 'string', nullable: true },
          mimeType: { type: 'string' },
          size: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Comment: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          displayName: { type: 'string' },
          email: { type: 'string' },
          content: { type: 'string' },
          status: { type: 'string', enum: ['PENDING', 'APPROVED', 'FLAGGED', 'REJECTED'] },
          articleId: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Obituary: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          content: { type: 'string' },
          publishedAt: { type: 'string', format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Advertisement: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string', nullable: true },
          imageUrl: { type: 'string', nullable: true },
          linkUrl: { type: 'string', nullable: true },
          position: { type: 'string', enum: ['sidebar', 'banner', 'header'] },
          variant: { type: 'string', enum: ['default', 'event', 'book'] },
          cropPosition: { type: 'string', nullable: true },
          badge: { type: 'string', nullable: true },
          metaText: { type: 'string', nullable: true },
          icon: { type: 'string', nullable: true },
          linkLabel: { type: 'string', nullable: true },
          active: { type: 'boolean' },
          order: { type: 'integer' },
        },
      },
      VisitorStats: {
        type: 'object',
        properties: {
          live: { type: 'integer' },
          today: { type: 'integer' },
          total: { type: 'integer' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          accessToken: { type: 'string' },
          refreshToken: { type: 'string' },
          user: { $ref: '#/components/schemas/User' },
        },
      },
    },
  },
  paths: {
    // ── Auth ──
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } } },
        responses: {
          '200': { description: 'Login successful', content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginResponse' } } } },
          '401': { description: 'Invalid credentials', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          '423': { description: 'Account locked' },
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Refresh access token',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } } } } },
        responses: {
          '200': { description: 'New tokens', content: { 'application/json': { schema: { type: 'object', properties: { accessToken: { type: 'string' }, refreshToken: { type: 'string' } } } } } },
          '401': { description: 'Invalid refresh token' },
        },
      },
    },
    // ── Articles ──
    '/articles': {
      get: {
        tags: ['Articles'],
        summary: 'List articles',
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 10 } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'] } },
          { name: 'category', in: 'query', schema: { type: 'string' }, description: 'Category slug' },
          { name: 'tag', in: 'query', schema: { type: 'string' }, description: 'Tag slug' },
          { name: 'author', in: 'query', schema: { type: 'string' }, description: 'Author slug' },
          { name: 'isBreaking', in: 'query', schema: { type: 'boolean' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['latest', 'most_read'] }, description: "'most_read' orders by view count" },
        ],
        responses: { '200': { description: 'Paginated articles', content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginatedResponse' } } } } },
      },
      post: {
        tags: ['Articles'],
        summary: 'Create article',
        security: [{ BearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title', 'content', 'categoryId'], properties: { title: { type: 'string' }, content: { type: 'string' }, excerpt: { type: 'string' }, categoryId: { type: 'string' }, tagIds: { type: 'array', items: { type: 'string' } }, featuredImage: { type: 'string' }, isBreaking: { type: 'boolean' }, status: { type: 'string', enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'] } } } } } },
        responses: { '201': { description: 'Created', content: { 'application/json': { schema: { $ref: '#/components/schemas/Article' } } } }, '400': { description: 'Validation error' } },
      },
    },
    '/articles/{idOrSlug}/related': {
      get: {
        tags: ['Articles'],
        summary: 'List articles related by shared tags or category',
        parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' }, description: 'Article slug' }],
        responses: { '200': { description: 'Up to 6 related articles' }, '404': { description: 'Not found' } },
      },
    },
    '/articles/{id}/view': {
      post: {
        tags: ['Articles'],
        summary: 'Record a view (deduplicated per session)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Article ID' }],
        requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['sessionId'], properties: { sessionId: { type: 'string' } } } } } },
        responses: { '200': { description: 'View counted or already counted' }, '400': { description: 'Invalid sessionId' }, '404': { description: 'Not found' } },
      },
    },
    '/articles/{idOrSlug}': {
      get: {
        tags: ['Articles'],
        summary: 'Get article by slug',
        parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' }, description: 'Article slug' }],
        responses: { '200': { description: 'Article', content: { 'application/json': { schema: { $ref: '#/components/schemas/Article' } } } }, '404': { description: 'Not found' } },
      },
      put: {
        tags: ['Articles'],
        summary: 'Update article',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' }, description: 'Article ID' }],
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, content: { type: 'string' }, excerpt: { type: 'string' }, categoryId: { type: 'string' }, tagIds: { type: 'array', items: { type: 'string' } }, featuredImage: { type: 'string' }, isBreaking: { type: 'boolean' }, status: { type: 'string' } } } } } },
        responses: { '200': { description: 'Updated' }, '404': { description: 'Not found' } },
      },
      delete: {
        tags: ['Articles'],
        summary: 'Delete article',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' }, description: 'Article ID' }],
        responses: { '200': { description: 'Deleted' }, '404': { description: 'Not found' } },
      },
    },
    // ── Categories ──
    '/categories': {
      get: { tags: ['Categories'], summary: 'List categories with children', responses: { '200': { description: 'Categories array', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Category' } } } } } } },
      post: { tags: ['Categories'], summary: 'Create category', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, description: { type: 'string' }, parentId: { type: 'string' }, iconUrl: { type: 'string', nullable: true }, iconKey: { type: 'string', nullable: true } } } } } }, responses: { '201': { description: 'Created' } } },
    },
    '/categories/with-latest': {
      get: { tags: ['Categories'], summary: 'Categories with their latest published article', parameters: [{ name: 'rootOnly', in: 'query', required: false, schema: { type: 'boolean', default: true }, description: 'Set false to include child categories' }], responses: { '200': { description: 'Array of categories, each with an `article` object or null' } } },
    },
    '/categories/meta/icons': {
      get: { tags: ['Categories'], summary: 'Built-in category icon keys', responses: { '200': { description: 'Object with an `icons` array of allowed iconKey values' } } },
    },
    '/categories/icon': {
      post: { tags: ['Categories'], summary: 'Upload a category icon', security: [{ BearerAuth: [] }], description: 'Accepts PNG, JPG, WebP or SVG up to 512KB. SVG is sanitized and rasterized to PNG before storage.', requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } }, responses: { '201': { description: 'Stored icon', content: { 'application/json': { schema: { type: 'object', properties: { url: { type: 'string' }, width: { type: 'number' }, height: { type: 'number' } } } } } }, '400': { description: 'INVALID_ICON' } } },
    },
    '/categories/{id}': {
      put: { tags: ['Categories'], summary: 'Update category', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, parentId: { type: 'string' }, iconUrl: { type: 'string', nullable: true }, iconKey: { type: 'string', nullable: true } } } } } }, responses: { '200': { description: 'Updated' } } },
      delete: { tags: ['Categories'], summary: 'Delete category (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    // ── Tags ──
    '/tags': {
      get: { tags: ['Tags'], summary: 'List tags', responses: { '200': { description: 'Tags array', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Tag' } } } } } } },
      post: { tags: ['Tags'], summary: 'Create tag', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } } } }, responses: { '201': { description: 'Created' } } },
    },
    '/tags/{id}': {
      put: { tags: ['Tags'], summary: 'Update tag', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' } } } } } }, responses: { '200': { description: 'Updated' } } },
      delete: { tags: ['Tags'], summary: 'Delete tag', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    // ── Users ──
    '/users': {
      get: { tags: ['Users'], summary: 'List users (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }, { name: 'pageSize', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'Paginated users' } } },
      post: { tags: ['Users'], summary: 'Create user (Admin)', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password', 'name'], properties: { email: { type: 'string' }, password: { type: 'string', minLength: 8 }, name: { type: 'string' }, role: { type: 'string', enum: ['ADMIN', 'EDITOR', 'AUTHOR'] } } } } } }, responses: { '201': { description: 'Created' }, '409': { description: 'Duplicate email' } } },
    },
    '/users/{id}': {
      put: { tags: ['Users'], summary: 'Update user (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Updated' } } },
      delete: { tags: ['Users'], summary: 'Delete user (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    // ── Media ──
    '/media': {
      get: { tags: ['Media'], summary: 'List media', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Media array', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Media' } } } } } } },
    },
    '/media/upload': {
      post: { tags: ['Media'], summary: 'Upload image', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } } }, responses: { '201': { description: 'Uploaded media', content: { 'application/json': { schema: { $ref: '#/components/schemas/Media' } } } }, '400': { description: 'Invalid file' } } },
    },
    '/media/{id}': {
      delete: { tags: ['Media'], summary: 'Delete media', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    // ── Comments ──
    '/comments/admin/all': {
      get: { tags: ['Comments'], summary: 'List all comments (Admin/Editor)', security: [{ BearerAuth: [] }], parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['PENDING', 'APPROVED', 'FLAGGED', 'REJECTED'] } }], responses: { '200': { description: 'Paginated comments' } } },
    },
    '/comments/{id}/approve': {
      put: { tags: ['Comments'], summary: 'Approve comment', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Approved' } } },
    },
    '/comments/{id}/reject': {
      put: { tags: ['Comments'], summary: 'Reject comment', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Rejected' } } },
    },
    // ── Settings ──
    '/settings/public': {
      get: { tags: ['Settings'], summary: 'Get public settings (no auth)', responses: { '200': { description: 'Settings object', content: { 'application/json': { schema: { type: 'object', additionalProperties: { type: 'string' } } } } } } },
    },
    '/settings': {
      get: { tags: ['Settings'], summary: 'Get all settings (Admin)', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Settings array', content: { 'application/json': { schema: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' } } } } } } } } },
      put: { tags: ['Settings'], summary: 'Update setting (Admin)', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' }, siteTitle: { type: 'string' }, siteDescription: { type: 'string' }, siteTagline: { type: 'string' } } } } } }, responses: { '200': { description: 'Updated settings' } } },
    },
    // ── Obituaries ──
    '/obituaries': {
      get: { tags: ['Obituaries'], summary: 'List approved obituaries; Admin/Editor may filter all statuses', parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }, { name: 'pageSize', in: 'query', schema: { type: 'integer' } }, { name: 'status', in: 'query', schema: { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED'] } }], responses: { '200': { description: 'Paginated obituaries' } } },
      post: { tags: ['Obituaries'], summary: 'Create obituary', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['name', 'content'], properties: { name: { type: 'string' }, content: { type: 'string', description: 'Publication content written by the publisher' }, ...obituaryDetailProperties, image: { type: 'string', format: 'binary' }, imageUrl: { type: 'string', format: 'uri' }, publishedAt: { type: 'string', format: 'date-time' } } } } } }, responses: { '201': { description: 'Created; Author-created posts remain pending review' } } },
    },
    '/obituaries/submit': {
      post: { tags: ['Obituaries'], summary: 'Submit an obituary for review', requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['firstName', 'dateOfDeath'], properties: { ...obituaryDetailProperties, photo: { type: 'string', format: 'binary' }, submitterName: { type: 'string' }, submitterEmail: { type: 'string', format: 'email' } } } } } }, responses: { '201': { description: 'Submitted and pending admin review' }, '400': { description: 'Validation or upload error' } } },
    },
    '/obituaries/slug/{slug}': {
      get: { tags: ['Obituaries'], summary: 'Get an approved obituary by slug', parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Obituary details' }, '404': { description: 'Not found' } } },
    },
    '/obituaries/{id}/image': {
      get: { tags: ['Obituaries'], summary: 'Get obituary image', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Image bytes', content: { 'image/jpeg': {}, 'image/png': {}, 'image/webp': {} } }, '404': { description: 'Not found' } } },
    },
    '/obituaries/{id}': {
      put: { tags: ['Obituaries'], summary: 'Edit obituary; Admin/Editor only may change review status', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, content: { type: 'string', description: 'Publication content written by the publisher' }, ...obituaryDetailProperties, status: { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED'] }, imageUrl: { type: 'string', format: 'uri' }, publishedAt: { type: 'string', format: 'date-time' } } } }, 'multipart/form-data': { schema: { type: 'object', properties: { name: { type: 'string' }, content: { type: 'string', description: 'Publication content written by the publisher' }, ...obituaryDetailProperties, status: { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED'] }, imageUrl: { type: 'string', format: 'uri' }, publishedAt: { type: 'string', format: 'date-time' }, image: { type: 'string', format: 'binary' } } } } } }, responses: { '200': { description: 'Updated' }, '403': { description: 'Insufficient permissions to review' } } },
      delete: { tags: ['Obituaries'], summary: 'Delete obituary', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    // ── Advertisements ──
    '/ads': {
      get: { tags: ['Advertisements'], summary: 'List ads (public: active only)', parameters: [{ name: 'position', in: 'query', required: false, schema: { type: 'string', enum: ['sidebar', 'banner', 'header'] } }], responses: { '200': { description: 'Ads array', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Advertisement' } } } } } } },
      post: { tags: ['Advertisements'], summary: 'Create ad (Admin)', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, description: { type: 'string' }, imageUrl: { type: 'string' }, linkUrl: { type: 'string' }, position: { type: 'string', enum: ['sidebar', 'banner', 'header'] }, variant: { type: 'string', enum: ['default', 'event', 'book'] }, badge: { type: 'string' }, metaText: { type: 'string' }, icon: { type: 'string', enum: ['calendar', 'book', 'ticket', 'megaphone', 'gift', 'users', 'heart', 'sparkles', 'star', 'globe'] }, linkLabel: { type: 'string' }, active: { type: 'boolean' } } } } } }, responses: { '201': { description: 'Created' } } },
    },
    '/ads/{id}': {
      get: { tags: ['Advertisements'], summary: 'Get an advertisement by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Advertisement', content: { 'application/json': { schema: { $ref: '#/components/schemas/Advertisement' } } } }, '404': { description: 'Not found' } } },
      put: { tags: ['Advertisements'], summary: 'Update ad (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Updated' } } },
      delete: { tags: ['Advertisements'], summary: 'Delete ad (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    // ── Visitors ──
    '/visitors/ping': {
      post: { tags: ['Visitors'], summary: 'Register/heartbeat visitor', requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { sessionId: { type: 'string' } } } } } }, responses: { '200': { description: 'Session ID', content: { 'application/json': { schema: { type: 'object', properties: { sessionId: { type: 'string' } } } } } } } },
    },
    '/visitors/stats': {
      get: { tags: ['Visitors'], summary: 'Get visitor statistics', responses: { '200': { description: 'Stats', content: { 'application/json': { schema: { $ref: '#/components/schemas/VisitorStats' } } } } } },
    },
    // ── Search ──
    '/search': {
      get: { tags: ['Search'], summary: 'Search public articles, obituaries, and videos', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 120 } }, { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } }, { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } }], responses: { '200': { description: 'Paginated public content results' }, '400': { description: 'Invalid search query or page' } } },
    },
    // ── Authors ──
    '/authors': {
      get: { tags: ['Authors'], summary: 'List authors', responses: { '200': { description: 'Authors array' } } },
    },
    '/authors/{slug}': {
      get: { tags: ['Authors'], summary: 'Get author by slug', parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Author' }, '404': { description: 'Not found' } } },
    },
    '/auth/reset-password': {
      post: { tags: ['Auth'], summary: 'Request a password reset link', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } } } } }, responses: { '200': { description: 'Generic confirmation; does not reveal whether the email is registered' }, '400': { description: 'Invalid email' } } },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Log out by discarding client-side tokens', responses: { '200': { description: 'Logout confirmation' } } },
    },
    '/media/{id}/image': {
      get: { tags: ['Media'], summary: 'Get a media image by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Image bytes', content: { 'image/*': { schema: { type: 'string', format: 'binary' } } } }, '404': { description: 'Media not found' } } },
    },
    '/comments': {
      post: { tags: ['Comments'], summary: 'Submit a comment for moderation', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['articleId', 'displayName', 'email', 'content'], properties: { articleId: { type: 'string' }, displayName: { type: 'string' }, email: { type: 'string', format: 'email' }, content: { type: 'string' }, parentId: { type: 'string', description: 'Optional: reply to an approved comment on the same article' } } } } } }, responses: { '201': { description: 'Comment accepted for moderation' }, '400': { description: 'Validation error' }, '404': { description: 'Article not found' } } },
    },
    '/comments/{articleId}': {
      get: { tags: ['Comments'], summary: 'List approved comments for an article (flat list with parentId for threading)', parameters: [{ name: 'articleId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Approved comments including parentId' } } },
    },
    '/ingest': {
      post: { tags: ['Ingest'], summary: 'Ingest an article (Admin)', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title', 'content', 'sourceUrl', 'categoryId', 'authorId'], properties: { title: { type: 'string' }, content: { type: 'string' }, excerpt: { type: 'string' }, sourceUrl: { type: 'string', format: 'uri' }, categoryId: { type: 'string' }, authorId: { type: 'string' }, tagIds: { type: 'array', items: { type: 'string' } }, featuredImage: { type: 'string' }, isBreaking: { type: 'boolean' }, status: { type: 'string', enum: ['DRAFT', 'PUBLISHED'] } } } } } }, responses: { '201': { description: 'Article created' }, '400': { description: 'Validation error or invalid category/author' }, '409': { description: 'Duplicate source URL or title' } } },
    },
    '/ads/meta/icons': {
      get: {
        tags: ['Advertisements'],
        summary: 'List supported advertisement icons, variants, and positions',
        responses: {
          '200': {
            description: 'Available values',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    icons: { type: 'array', items: { type: 'string' } },
                    variants: { type: 'array', items: { type: 'string' } },
                    positions: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/videos/categories': {
      get: { tags: ['Videos'], summary: 'List video categories', responses: { '200': { description: 'Video category array' } } },
      post: { tags: ['Videos'], summary: 'Create a video category', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'slug'], properties: { name: { type: 'string' }, slug: { type: 'string' } } } } } }, responses: { '201': { description: 'Created' }, '400': { description: 'Validation error' } } },
    },
    '/videos/categories/{id}': {
      delete: { tags: ['Videos'], summary: 'Delete a video category (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } },
    },
    '/videos': {
      get: { tags: ['Videos'], summary: 'List videos (public requests receive active videos only)', responses: { '200': { description: 'Video array' } } },
      post: { tags: ['Videos'], summary: 'Create a video (Admin/Editor)', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title', 'videoUrl'], properties: { title: { type: 'string' }, description: { type: 'string' }, videoUrl: { type: 'string', format: 'uri' }, thumbnailUrl: { type: 'string' }, platform: { type: 'string', enum: ['youtube', 'vimeo', 'dailymotion', 'other'] }, active: { type: 'boolean' }, order: { type: 'number' }, categoryId: { type: 'string', nullable: true } } } } } }, responses: { '201': { description: 'Created' }, '400': { description: 'Validation error' } } },
    },
    '/videos/{idOrSlug}': {
      get: { tags: ['Videos'], summary: 'Get a video by ID or slug', parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Video' }, '404': { description: 'Not found' } } },
      put: { tags: ['Videos'], summary: 'Update a video (Admin/Editor)', security: [{ BearerAuth: [] }], parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' }, description: 'Video ID' }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string' }, videoUrl: { type: 'string', format: 'uri' }, thumbnailUrl: { type: 'string' }, platform: { type: 'string', enum: ['youtube', 'vimeo', 'dailymotion', 'other'] }, active: { type: 'boolean' }, order: { type: 'number' }, categoryId: { type: 'string', nullable: true } } } } } }, responses: { '200': { description: 'Updated' }, '400': { description: 'Validation error' } } },
      delete: { tags: ['Videos'], summary: 'Delete a video (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'idOrSlug', in: 'path', required: true, schema: { type: 'string' }, description: 'Video ID' }], responses: { '200': { description: 'Deleted' } } },
    },
    '/public-auth/config': {
      get: { tags: ['Public Auth'], summary: 'Get frontend authentication configuration', responses: { '200': { description: 'Configuration including the Google client ID' } } },
    },
    '/public-auth/register/request-code': {
      post: { tags: ['Public Auth'], summary: 'Request an email verification code', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'email', 'password', 'confirmPassword'], properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' }, phone: { type: 'string' }, address: { type: 'string' }, password: { type: 'string', minLength: 6 }, confirmPassword: { type: 'string' } } } } } }, responses: { '200': { description: 'Verification code sent' }, '400': { description: 'Validation error' }, '429': { description: 'Rate limit exceeded' }, '503': { description: 'Email verification is not configured' } } },
    },
    '/public-auth/register/verify-code': {
      post: { tags: ['Public Auth'], summary: 'Verify code and complete registration', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'email', 'password', 'confirmPassword', 'verificationCode'], properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' }, phone: { type: 'string' }, address: { type: 'string' }, password: { type: 'string', minLength: 6 }, confirmPassword: { type: 'string' }, verificationCode: { type: 'string', pattern: '^\\\\d{6}$' } } } } } }, responses: { '201': { description: 'Registered' }, '400': { description: 'Invalid or expired verification code' }, '409': { description: 'Email already registered' } } },
    },
    '/public-auth/google': {
      post: { tags: ['Public Auth'], summary: 'Sign in or register with a Google identity token', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['credential'], properties: { credential: { type: 'string', description: 'Google ID token' } } } } } }, responses: { '200': { description: 'Authenticated frontend user and JWT' }, '400': { description: 'Invalid Google credential' }, '429': { description: 'Rate limit exceeded' } } },
    },
    '/public-auth/login': {
      post: { tags: ['Public Auth'], summary: 'Log in a frontend user', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } } } } }, responses: { '200': { description: 'Authenticated frontend user and JWT' }, '401': { description: 'Invalid credentials' }, '423': { description: 'Account locked' }, '429': { description: 'Rate limit exceeded' } } },
    },
    '/public-auth/password-reset/request': {
      post: { tags: ['Public Auth'], summary: 'Request a frontend password reset code', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } } } } }, responses: { '202': { description: 'Generic accepted response' }, '400': { description: 'Validation error' }, '429': { description: 'Rate limit exceeded' }, '503': { description: 'Email delivery is not configured' } } },
    },
    '/public-auth/password-reset/confirm': {
      post: { tags: ['Public Auth'], summary: 'Confirm a reset code and set a new password', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'verificationCode', 'password', 'confirmPassword'], properties: { email: { type: 'string', format: 'email' }, verificationCode: { type: 'string', pattern: '^\\\\d{6}$' }, password: { type: 'string', minLength: 8 }, confirmPassword: { type: 'string' } } } } } }, responses: { '200': { description: 'Password updated' }, '400': { description: 'Invalid or expired code' }, '429': { description: 'Too many attempts' } } },
    },
    '/public-auth/password-reset/confirm-link': {
      post: { tags: ['Public Auth'], summary: 'Set a new password using the single-use emailed reset link', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['token', 'password', 'confirmPassword'], properties: { token: { type: 'string' }, password: { type: 'string', minLength: 8 }, confirmPassword: { type: 'string' } } } } } }, responses: { '200': { description: 'Password updated' }, '400': { description: 'Invalid, expired, or already-used link' }, '429': { description: 'Rate limit exceeded' } } },
    },
    '/public-auth/change-password': {
      post: { tags: ['Public Auth'], summary: 'Change the current frontend user password (also clears mustChangePassword)', security: [{ BearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['currentPassword', 'newPassword', 'confirmPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 8 }, confirmPassword: { type: 'string' } } } } } }, responses: { '200': { description: 'Password changed; fresh token returned' }, '400': { description: 'Validation error' }, '401': { description: 'Missing token or wrong current password' }, '429': { description: 'Rate limit exceeded' } } },
    },
    '/public-auth/me': {
      get: { tags: ['Public Auth'], summary: 'Get the current frontend user', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Current user profile' }, '401': { description: 'Missing or invalid bearer token' }, '404': { description: 'User not found' } } },
    },
    '/public-auth/admin/list': {
      get: { tags: ['Public Auth'], summary: 'List frontend users (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } }, { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } }], responses: { '200': { description: 'Paginated frontend users' } } },
    },
    '/public-auth/admin/{id}/toggle': {
      put: { tags: ['Public Auth'], summary: 'Enable or disable a frontend user (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'User status updated' }, '404': { description: 'User not found' } } },
    },
    '/public-auth/admin/{id}/unlock': {
      put: { tags: ['Public Auth'], summary: 'Unlock a frontend user and email a one-time temporary password (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'User unlocked; temporary password emailed' }, '400': { description: 'User inactive' }, '404': { description: 'User not found' }, '429': { description: 'Regeneration cooldown active' }, '502': { description: 'Email delivery failed' }, '503': { description: 'Email delivery is not configured' } } },
    },
    '/public-auth/admin/{id}/password-reset': {
      post: { tags: ['Public Auth'], summary: 'Send or resend a frontend password reset code (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '202': { description: 'Reset code sent' }, '400': { description: 'User inactive' }, '404': { description: 'User not found' }, '429': { description: 'Resend cooldown active' }, '502': { description: 'Email delivery failed' }, '503': { description: 'Email delivery is not configured' } } },
    },
    '/public-auth/admin/{id}/temp-password': {
      post: { tags: ['Public Auth'], summary: 'Email a one-time temporary password; user must set a new password on next login (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '202': { description: 'Temporary password emailed' }, '400': { description: 'User inactive' }, '404': { description: 'User not found' }, '429': { description: 'Regeneration cooldown active' }, '502': { description: 'Email delivery failed' }, '503': { description: 'Email delivery is not configured' } } },
    },
    '/public-auth/admin/{id}': {
      delete: { tags: ['Public Auth'], summary: 'Delete a frontend user (Admin)', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' }, '404': { description: 'User not found' } } },
    },
    '/notifications': {
      get: { tags: ['Notifications'], summary: 'List admin/editor notifications', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Notification array' } } },
    },
    '/notifications/unread-count': {
      get: { tags: ['Notifications'], summary: 'Get unread notification count', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Unread count' } } },
    },
    '/notifications/{id}/read': {
      put: { tags: ['Notifications'], summary: 'Mark a notification as read', security: [{ BearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Updated' }, '404': { description: 'Notification not found' } } },
    },
    '/notifications/read-all': {
      put: { tags: ['Notifications'], summary: 'Mark all notifications as read', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Updated' } } },
    },
    '/dashboard/stats': {
      get: { tags: ['Dashboard'], summary: 'Get dashboard statistics (Admin/Editor)', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Counts for articles, comments, and other dashboard metrics' } } },
    },
    '/feed/rss': {
      get: { tags: ['Feeds'], summary: 'Get the RSS feed', responses: { '200': { description: 'RSS XML', content: { 'application/rss+xml': { schema: { type: 'string' } } } } } },
    },
    '/feed/json': {
      get: { tags: ['Feeds'], summary: 'Get the JSON Feed', responses: { '200': { description: 'JSON Feed document' } } },
    },
    '/sitemap': {
      get: { tags: ['Sitemap'], summary: 'List sitemap entries', responses: { '200': { description: 'Array of public URLs and update metadata' } } },
    },
    '/health': {
      get: { tags: ['System'], summary: 'Check API process health', responses: { '200': { description: 'Health status and timestamp' } } },
    },
    '/docs.json': {
      get: { tags: ['System'], summary: 'Get the OpenAPI specification as JSON', responses: { '200': { description: 'OpenAPI document', content: { 'application/json': { schema: { type: 'object' } } } } } },
    },
  },
  tags: [
    { name: 'Auth', description: 'Authentication endpoints' },
    { name: 'Articles', description: 'News article CRUD' },
    { name: 'Categories', description: 'Category management' },
    { name: 'Tags', description: 'Tag management' },
    { name: 'Users', description: 'User management (Admin)' },
    { name: 'Media', description: 'Media library' },
    { name: 'Comments', description: 'Comment moderation' },
    { name: 'Settings', description: 'Site settings' },
    { name: 'Obituaries', description: 'Obituary management' },
    { name: 'Advertisements', description: 'Advertisement management' },
    { name: 'Visitors', description: 'Visitor tracking' },
    { name: 'Search', description: 'Public article, obituary, and video search' },
    { name: 'Authors', description: 'Author profiles' },
    { name: 'Public Auth', description: 'Authentication for frontend/customer accounts' },
    { name: 'Videos', description: 'Video categories and video content' },
    { name: 'Notifications', description: 'Admin/editor notifications' },
    { name: 'Dashboard', description: 'Administrative dashboard statistics' },
    { name: 'Feeds', description: 'RSS and JSON feeds' },
    { name: 'Ingest', description: 'Trusted article ingestion' },
    { name: 'Sitemap', description: 'Generated sitemap entries' },
    { name: 'System', description: 'Health and API documentation endpoints' },
  ],
};

// Swagger UI is NOT public — it requires HTTP Basic auth credentials from
// SWAGGER_USER / SWAGGER_PASS env vars. When unset, docs return 404.
function swaggerGate(req: Request, res: Response, next: NextFunction) {
  const user = process.env.SWAGGER_USER;
  const pass = process.env.SWAGGER_PASS;
  if (!user || !pass) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    return;
  }
  const header = req.headers.authorization;
  if (header?.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    const u = decoded.slice(0, idx);
    const p = decoded.slice(idx + 1);
    const okU = crypto.timingSafeEqual(Buffer.from(u), Buffer.from(user));
    const okP = crypto.timingSafeEqual(Buffer.from(p), Buffer.from(pass));
    if (okU && okP) { next(); return; }
  }
  res.set('WWW-Authenticate', 'Basic realm="API Docs"');
  res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
}

export function setupSwagger(app: Express) {
  app.use('/api/docs', swaggerGate, swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'OORUM URAVUM API Docs',
  }));
  app.get('/api/docs.json', swaggerGate, (_req, res) => res.json(swaggerSpec));
}
