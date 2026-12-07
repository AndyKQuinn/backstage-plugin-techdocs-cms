/*
 * Copyright 2026 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { buildFeatureProfile, loadMkdocsConfig } from './config';

describe('loadMkdocsConfig', () => {
  it('tolerates MkDocs tags', () => {
    const cfg = loadMkdocsConfig(`site_name: !ENV [SITE_NAME, "Docs"]
theme:
  custom_dir: !relative $config_dir/overrides
markdown_extensions:
  - pymdownx.emoji:
      emoji_index: !!python/name:material.extensions.emoji.twemoji
      emoji_generator: !!python/name:material.extensions.emoji.to_svg
  - pymdownx.superfences:
      custom_fences:
        - name: mermaid
          format: !!python/object/apply:pymdownx.superfences.fence_code_format
`);
    expect(cfg.value.markdown_extensions).toHaveLength(2);
    expect(cfg.document.toString()).toContain('!ENV');
    expect(cfg.document.toString()).toContain(
      '!!python/name:material.extensions.emoji.twemoji',
    );
  });

  it('throws on broken YAML', () => {
    expect(() => loadMkdocsConfig('nav: [unclosed')).toThrow(
      /Invalid mkdocs.yml/,
    );
  });
});

describe('buildFeatureProfile', () => {
  it('expands techdocs-core implied extensions', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'site_name: X\nplugins:\n  - techdocs-core\n',
    });
    for (const ext of [
      'admonition',
      'pymdownx.details',
      'pymdownx.superfences',
      'pymdownx.tabbed',
      'pymdownx.tasklist',
      'toc',
      'tables',
      'footnotes',
    ]) {
      expect(p.markdownExtensions).toContain(ext);
    }
    expect(p.siteName).toBe('X');
    expect(p.docsDir).toBe('docs');
  });

  it('detects literate-nav with a custom nav file', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'services/a/mkdocs.yml',
      mkdocsText:
        'plugins:\n  - literate-nav:\n      nav_file: NAVIGATION.md\ndocs_dir: content\n',
    });
    expect(p.navStrategy).toBe('literate-nav');
    expect(p.navFile).toBe('services/a/content/NAVIGATION.md');
    expect(p.docsDir).toBe('services/a/content');
    expect(p.navEditable).toBe(true);
  });

  it('defaults the literate-nav file to SUMMARY.md', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'plugins: [techdocs-core, literate-nav]\n',
    });
    expect(p.navFile).toBe('docs/SUMMARY.md');
  });

  it('detects mkdocs nav', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'nav:\n  - Home: index.md\nplugins: [techdocs-core]\n',
    });
    expect(p.navStrategy).toBe('mkdocs-nav');
    expect(p.navFile).toBe('mkdocs.yml');
  });

  it('detects awesome-pages as read-only nav', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'plugins: [techdocs-core, awesome-pages]\n',
    });
    expect(p.navStrategy).toBe('awesome-pages');
    expect(p.navEditable).toBe(false);
  });

  it('marks monorepo sites as read-only nav', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText:
        "nav:\n  - A: '!include ./a/mkdocs.yml'\nplugins: [monorepo]\n",
    });
    expect(p.navStrategy).toBe('mkdocs-nav');
    expect(p.navEditable).toBe(false);
  });

  it('falls back to implicit navigation', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'plugins: [techdocs-core]\n',
    });
    expect(p.navStrategy).toBe('implicit');
    expect(p.navFile).toBeUndefined();
  });

  it('uses defaults when mkdocs.yml is missing', () => {
    const p = buildFeatureProfile({ mkdocsPath: 'mkdocs.yml' });
    expect(p).toMatchObject({
      configMissing: true,
      docsDir: 'docs',
      navStrategy: 'implicit',
    });
    expect(p.markdownExtensions).toContain('admonition');
  });

  it('runs custom detectors', () => {
    const p = buildFeatureProfile({
      mkdocsPath: 'mkdocs.yml',
      mkdocsText: 'plugins: [kroki]\n',
      detectors: [
        ({ profile }) =>
          profile.plugins.includes('kroki') ? { diagrams: true } : undefined,
      ],
    });
    expect(p.custom).toEqual({ diagrams: true });
  });
});
