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

/*
 * End-to-end tests for the TechDocs CMS, run against the dev app with the
 * local-git provider: saves go to a sandbox git repo, so no GitHub, GitLab
 * or Docker is needed. They use their own docs site (examples/docs/e2e,
 * entity `e2e-test-docs`) and discard every change they make.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { expect, Page, test } from '@playwright/test';

const BACKEND = process.env.BACKEND_URL ?? 'http://localhost:7007';
const ENTITY = 'component:default/e2e-test-docs';
const EDITOR = '/techdocs-cms/edit/default/component/e2e-test-docs';
const WORKSPACE = resolve(__dirname, '../../..');
const FOLDER = join(WORKSPACE, 'examples/docs/e2e');
// Same location and naming as packages/backend/src/localGit.
const SANDBOX = join(
  WORKSPACE,
  'packages/backend/.techdocs-cms-local',
  `${basename(FOLDER)}-${createHash('sha1')
    .update(FOLDER)
    .digest('hex')
    .slice(0, 8)}.git`,
);
const SCM_HEADER = { 'x-techdocs-cms-scm-token': 'local' };

const git = (...args: string[]) =>
  execFileSync('git', [`--git-dir=${SANDBOX}`, ...args], { encoding: 'utf8' });

interface Review {
  iid: number;
  title: string;
  draft: boolean;
  closed: boolean;
  sourceBranch: string;
}
const reviews = (): Review[] => {
  const file = join(SANDBOX, 'techdocs-cms-reviews.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
};
const openReviews = () => reviews().filter(r => !r.closed);

async function guestToken(page: Page): Promise<string> {
  const res = await page.request.get(`${BACKEND}/api/auth/guest/refresh`);
  return (await res.json()).backstageIdentity.token;
}

/** Discards the guest's change sets for the e2e site, through the API. */
async function discardAll(page: Page) {
  const token = await guestToken(page);
  const headers = { Authorization: `Bearer ${token}`, ...SCM_HEADER };
  const res = await page.request.get(
    `${BACKEND}/api/techdocs-cms/me/changesets`,
    { headers },
  );
  const list: Array<{ id: string; entityRef: string; status: string }> =
    await res.json();
  for (const cs of list) {
    if (cs.entityRef === ENTITY && cs.status === 'active') {
      await page.request.delete(
        `${BACKEND}/api/techdocs-cms/changesets/${cs.id}`,
        {
          headers,
        },
      );
    }
  }
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('TechDocs CMS Dev Catalog')).toBeVisible();
}

/** Fails the test on uncaught page errors, like the Tiptap mount error. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  return errors;
}

const editor = (page: Page) => page.locator('.ProseMirror');
const status = (page: Page, label: string | RegExp) =>
  page.getByText(label, { exact: true });

async function openEditor(page: Page, path?: string) {
  await page.goto(path ? `${EDITOR}?path=${path}` : EDITOR);
  await expect(editor(page)).toBeVisible();
}

async function saveAsDraft(page: Page, title: string) {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Save and propose changes')).toBeVisible();
  await dialog.getByLabel('Title of the change').fill(title);
  await dialog
    .getByLabel('Describe the change (commit message)')
    .fill(`${title} (e2e)`);
  await dialog
    .getByRole('button', { name: 'Save as Draft merge request' })
    .click();
  await expect(dialog.getByText('Saved.')).toBeVisible();
  await expect(
    dialog.getByRole('link', { name: 'View your Draft merge request' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
}

async function discardInEditor(page: Page) {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Discard change…' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard' })
    .click();
  await expect(status(page, 'No changes')).toBeVisible();
}

test.describe('TechDocs CMS with local git', () => {
  // Tests in a file run in order on one worker, which they need: they share
  // one docs site and one guest user.

  const diskIndex = readFileSync(join(FOLDER, 'docs/index.md'), 'utf8');

  test.beforeEach(async ({ page }) => {
    await discardAll(page);
    await signIn(page);
  });

  test.afterEach(async ({ page }) => {
    await discardAll(page);
    // The docs folder itself is never written.
    expect(readFileSync(join(FOLDER, 'docs/index.md'), 'utf8')).toBe(diskIndex);
  });

  test('opens local docs editable, and opening them saves nothing', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openEditor(page);

    await expect(
      editor(page).getByRole('heading', { name: 'E2E Test Docs' }),
    ).toBeVisible();
    await expect(page.getByText('can’t be edited here')).toHaveCount(0);
    await expect(status(page, 'No changes')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Save', exact: true }),
    ).toBeDisabled();

    // Switching modes remounts the editor; neither may count as an edit.
    await page.getByRole('button', { name: 'Markdown source' }).click();
    await expect(page.locator('.cm-editor')).toBeVisible();
    await page.getByRole('button', { name: 'Visual' }).click();
    await expect(editor(page)).toBeVisible();
    // Longer than the delay before drafts are sent to the server.
    await page.waitForTimeout(3_000);

    await expect(status(page, 'No changes')).toBeVisible();
    await expect(page.getByText('couldn’t be saved')).toHaveCount(0);
    expect(openReviews()).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  test('edit, save as a draft merge request, mark ready, discard', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openEditor(page);

    await editor(page).getByText('The end-to-end tests edit').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Edited by Playwright.');
    await expect(status(page, 'Unsaved changes')).toBeVisible();

    await saveAsDraft(page, 'E2E edit');
    await expect(status(page, /^Draft !\d+$/)).toBeVisible();

    // The sandbox has a branch with exactly that edit, and a draft review.
    const [review] = openReviews();
    expect(review).toMatchObject({ title: 'E2E edit', draft: true });
    const saved = git('show', `${review.sourceBranch}:docs/index.md`);
    expect(saved).toContain('Edited by Playwright.');
    // Untouched parts are kept byte for byte.
    expect(saved).toContain(
      '!!! note\n    The tests check that this note survives a save untouched.\n',
    );
    expect(git('diff', '--name-only', 'main', review.sourceBranch).trim()).toBe(
      'docs/index.md',
    );

    await page.getByRole('button', { name: 'Ready for review' }).click();
    await expect(status(page, /^In review !\d+$/)).toBeVisible();
    expect(openReviews()[0].draft).toBe(false);

    // It's listed under My doc changes.
    await page.goto('/techdocs-cms');
    await expect(page.getByRole('link', { name: 'E2E edit' })).toBeVisible();

    await openEditor(page);
    await discardInEditor(page);
    expect(openReviews()).toHaveLength(0);
    expect(git('branch', '--list', review.sourceBranch).trim()).toBe('');
    expect(errors).toEqual([]);
  });

  test('switching pages shows each page and changes neither', async ({
    page,
  }) => {
    await openEditor(page);
    const nav = page.getByRole('tree', { name: 'Site navigation' });
    // Back and forth, so the second visits reuse already-loaded drafts.
    for (const [name, heading] of [
      ['Guide', 'Guide'],
      ['Home', 'E2E Test Docs'],
      ['Guide', 'Guide'],
      ['Home', 'E2E Test Docs'],
    ]) {
      await nav.getByText(name, { exact: true }).click();
      await expect(editor(page).getByRole('heading').first()).toHaveText(
        heading,
      );
    }
    await page.waitForTimeout(3_000);
    await expect(status(page, 'No changes')).toBeVisible();
  });

  test('add a page to the navigation and save it', async ({ page }) => {
    await openEditor(page);

    await page.getByRole('button', { name: 'New page' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Page title').fill('E2E New Page');
    await expect(dialog.getByLabel('File')).toHaveValue('e2e-new-page.md');
    await dialog.getByRole('button', { name: 'Create page' }).click();

    await expect(
      editor(page).getByRole('heading', { name: 'E2E New Page' }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('tree', { name: 'Site navigation' })
        .getByText('E2E New Page'),
    ).toBeVisible();

    await saveAsDraft(page, 'E2E new page');
    const [review] = openReviews();
    expect(git('show', `${review.sourceBranch}:docs/e2e-new-page.md`)).toMatch(
      /^# E2E New Page\n/,
    );
    const mkdocs = git('show', `${review.sourceBranch}:mkdocs.yml`);
    expect(mkdocs).toContain('E2E New Page: e2e-new-page.md');

    await discardInEditor(page);
  });

  test('fix a spelling mistake from the spellcheck menu', async ({ page }) => {
    const errors = watchErrors(page);
    await openEditor(page, 'docs/guide.md');

    const word = editor(page).locator('.cms-misspelled', {
      hasText: 'mispeled',
    });
    await expect(word).toBeVisible({ timeout: 15_000 });
    await word.click();
    await page
      .getByRole('menuitem', { name: 'misspelled', exact: true })
      .click();

    await expect(editor(page)).toContainText('This page has a misspelled word');
    await expect(status(page, 'Unsaved changes')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
