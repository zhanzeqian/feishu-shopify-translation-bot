import { config } from "../config.js";

export class HomepageTranslationsService {
  constructor(shopify) {
    this.shopify = shopify;
  }

  async exportRows(locales = config.defaultLocales) {
    const rows = [];

    for (const type of config.homepage.types) {
      const metaobject = await this.shopify.getMetaobjectByHandle(type, config.homepage.handle);

      if (!metaobject) {
        throw new Error(`Metaobject not found: ${type}/${config.homepage.handle}`);
      }

      const sourceResource = await this.shopify.getTranslatableResource(metaobject.id);
      const translationsByLocale = {};

      for (const locale of locales) {
        const resource = await this.shopify.getTranslatableResource(metaobject.id, locale);
        translationsByLocale[locale] = new Map(resource.translations.map((item) => [item.key, item]));
      }

      for (const source of sourceResource.translatableContent) {
        const row = {
          metaobject_type: type,
          handle: config.homepage.handle,
          resource_id: metaobject.id,
          field_key: source.key,
          field_name: source.key,
          source_locale: source.locale,
          source_value: source.value
        };

        for (const locale of locales) {
          const translation = translationsByLocale[locale].get(source.key);
          row[`${locale}_value`] = translation ? translation.value : "";
          row[`${locale}_outdated`] = translation ? String(Boolean(translation.outdated)).toUpperCase() : "";
          row[`${locale}_updated_at`] = translation ? translation.updatedAt : "";
        }

        rows.push(row);
      }
    }

    return rows;
  }

  async importRows(rows, locales = config.defaultLocales, options = {}) {
    const dryRun = Boolean(options.dryRun);
    const byResource = new Map();

    for (const row of rows) {
      if (!row.resource_id || !row.field_key) continue;

      for (const locale of locales) {
        const value = row[`${locale}_value`];

        if (value === undefined || value === "") continue;

        if (!byResource.has(row.resource_id)) {
          byResource.set(row.resource_id, []);
        }

        byResource.get(row.resource_id).push({
          locale,
          key: row.field_key,
          value
        });
      }
    }

    const summary = {
      resources: byResource.size,
      translationsPlanned: 0,
      translationsImported: 0,
      dryRun,
      errors: []
    };

    for (const [resourceId, translations] of byResource.entries()) {
      const digestByKey = await this.shopify.getDigestByKey(resourceId);
      const translationsWithDigest = translations
        .map((translation) => ({
          ...translation,
          translatableContentDigest: digestByKey.get(translation.key)
        }))
        .filter((translation) => translation.translatableContentDigest);

      summary.translationsPlanned += translationsWithDigest.length;

      if (dryRun || translationsWithDigest.length === 0) {
        continue;
      }

      for (const group of chunk(translationsWithDigest, 100)) {
        await this.shopify.registerTranslations(resourceId, group);
        summary.translationsImported += group.length;
      }
    }

    return summary;
  }

  async checkField(fieldKey, locales = ["es"]) {
    for (const type of config.homepage.types) {
      const metaobject = await this.shopify.getMetaobjectByHandle(type, config.homepage.handle);
      if (!metaobject) continue;

      const sourceResource = await this.shopify.getTranslatableResource(metaobject.id);
      const source = sourceResource.translatableContent.find((item) => item.key === fieldKey);
      if (!source) continue;

      const translations = {};

      for (const locale of locales) {
        const resource = await this.shopify.getTranslatableResource(metaobject.id, locale);
        translations[locale] = resource.translations.find((item) => item.key === fieldKey) || null;
      }

      return {
        metaobject_type: type,
        handle: config.homepage.handle,
        resource_id: metaobject.id,
        field_key: fieldKey,
        source,
        translations
      };
    }

    throw new Error(`Field not found in homepage metaobjects: ${fieldKey}`);
  }
}

function chunk(items, size) {
  const chunks = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}
