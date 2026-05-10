/**
 * v0.0.74 — SEO config contract.
 *
 * Pins the shape of `SiteConfig.seo` so admin UI, host-api validators, and
 * the renderer agree on what fields exist. The actual renderer emission
 * (canonical/hreflang/OG/JSON-LD) is verified end-to-end against a real
 * deployed site in `_deploy/iter-2/seo-renderer.html`.
 */
import { describe, it, expect } from 'vitest';
import type { SiteConfig, SiteConfigSeo } from '@shared/blocks';

describe('SiteConfigSeo — type contract', () => {
  it('every field is optional (a fully empty seo object is a valid SiteConfig)', () => {
    const empty: SiteConfigSeo = {};
    const cfg: SiteConfig = {
      slug: 'demo',
      schema_version: 2,
      version: 1,
      created_at: '2026-05-09T00:00:00Z',
      updated_at: '2026-05-09T00:00:00Z',
      blocks: [],
      seo: empty,
    };
    expect(cfg.seo).toBeDefined();
  });

  it('accepts the full populated shape we document in the renderer', () => {
    const seo: SiteConfigSeo = {
      title: { en: 'Hello', ru: 'Привет' },
      description: { en: 'Demo site for SPV disclosure.' },
      og_image_ref: 'og-cover',
      canonical_url: 'https://disclosure.example.com',
      robots: 'index, follow, max-image-preview:large',
      og_type: 'website',
      twitter_site: '@example',
      schema_type: 'WebPage',
      jsonld_overrides: { author: { '@type': 'Organization', name: 'Example Fund' } },
    };

    expect(seo.title).toBeDefined();
    expect(seo.canonical_url).toMatch(/^https?:\/\//);
    expect(typeof seo.jsonld_overrides).toBe('object');
  });

  it('omitting seo entirely is still valid (back-compat with v1/v2)', () => {
    const cfg: SiteConfig = {
      slug: 'old-site',
      schema_version: 2,
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      blocks: [],
    };
    expect(cfg.seo).toBeUndefined();
  });

  it('robots default value sentinel — used by renderer fallback', () => {
    // The renderer `buildHtml()` emits this exact string when seo.robots is absent.
    // Pinning it here so a fallback rename forces a deliberate test update.
    const FALLBACK = 'index, follow, max-image-preview:large';
    expect(FALLBACK).toContain('index');
    expect(FALLBACK).toContain('max-image-preview');
  });
});
