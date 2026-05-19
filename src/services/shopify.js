import { config } from "../config.js";

export class ShopifyService {
  constructor(options = config.shopify) {
    this.shop = options.shop;
    this.token = options.token;
    this.apiVersion = options.apiVersion;
  }

  async graphql(query, variables = {}) {
    const response = await fetch(`https://${this.shop}/admin/api/${this.apiVersion}/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": this.token
      },
      body: JSON.stringify({ query, variables })
    });

    const text = await response.text();
    let json;

    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Shopify returned non-JSON response (${response.status}): ${text}`);
    }

    if (!response.ok) {
      throw new Error(`Shopify HTTP ${response.status}: ${JSON.stringify(json, null, 2)}`);
    }

    if (json.errors && json.errors.length) {
      throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors, null, 2)}`);
    }

    return json.data;
  }

  async getMetaobjectByHandle(type, handle) {
    const query = `
      query MetaobjectByHandle($handle: MetaobjectHandleInput!) {
        metaobjectByHandle(handle: $handle) {
          id
          handle
          type
        }
      }
    `;

    const result = await this.graphql(query, { handle: { type, handle } });
    return result.metaobjectByHandle;
  }

  async getTranslatableResource(resourceId, locale) {
    if (!locale) {
      const query = `
        query TranslatableResource($resourceId: ID!) {
          translatableResource(resourceId: $resourceId) {
            translatableContent {
              key
              value
              digest
              locale
            }
          }
        }
      `;

      const result = await this.graphql(query, { resourceId });

      if (!result.translatableResource) {
        throw new Error(`Resource is not translatable or was not found: ${resourceId}`);
      }

      return { ...result.translatableResource, translations: [] };
    }

    const query = `
      query TranslatableResource($resourceId: ID!, $locale: String!) {
        translatableResource(resourceId: $resourceId) {
          translatableContent {
            key
            value
            digest
            locale
          }
          translations(locale: $locale) {
            key
            value
            locale
            outdated
            updatedAt
          }
        }
      }
    `;

    const result = await this.graphql(query, { resourceId, locale });

    if (!result.translatableResource) {
      throw new Error(`Resource is not translatable or was not found: ${resourceId}`);
    }

    return result.translatableResource;
  }

  async registerTranslations(resourceId, translations) {
    const mutation = `
      mutation RegisterTranslations($resourceId: ID!, $translations: [TranslationInput!]!) {
        translationsRegister(resourceId: $resourceId, translations: $translations) {
          translations {
            key
            locale
            value
          }
          userErrors {
            field
            message
            code
          }
        }
      }
    `;

    const result = await this.graphql(mutation, { resourceId, translations });
    const payload = result.translationsRegister;

    if (payload.userErrors && payload.userErrors.length) {
      throw new Error(`translationsRegister userErrors for ${resourceId}:\n${JSON.stringify(payload.userErrors, null, 2)}`);
    }

    return payload.translations;
  }

  async getDigestByKey(resourceId) {
    const resource = await this.getTranslatableResource(resourceId);
    return new Map(resource.translatableContent.map((item) => [item.key, item.digest]));
  }
}

