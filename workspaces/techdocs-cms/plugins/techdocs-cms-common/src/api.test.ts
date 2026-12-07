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
import {
  saveChangeSetRequestSchema,
  stageFilesRequestSchema,
  uploadAssetRequestSchema,
} from './api';

describe('stageFilesRequestSchema', () => {
  it('accepts each action', () => {
    expect(
      stageFilesRequestSchema.parse({
        files: [
          { action: 'upsert', path: 'docs/index.md', content: '# Hi' },
          { action: 'delete', path: 'docs/old.md' },
          { action: 'move', path: 'docs/new.md', previousPath: 'docs/a.md' },
        ],
      }).files,
    ).toHaveLength(3);
  });

  it.each(['/etc/passwd', 'docs/../../secret', '../x.md'])(
    'rejects unsafe path %s',
    path => {
      expect(
        stageFilesRequestSchema.safeParse({
          files: [{ action: 'delete', path }],
        }).success,
      ).toBe(false);
    },
  );
});

describe('saveChangeSetRequestSchema', () => {
  it('requires a revision and messages', () => {
    expect(saveChangeSetRequestSchema.safeParse({}).success).toBe(false);
    expect(
      saveChangeSetRequestSchema.safeParse({
        revision: 0,
        commitMessage: 'docs: update',
        title: 'Update docs',
      }).success,
    ).toBe(true);
  });
});

describe('uploadAssetRequestSchema', () => {
  it('only accepts images', () => {
    const base = { pagePath: 'docs/index.md', fileName: 'a.png', data: 'AA==' };
    expect(
      uploadAssetRequestSchema.safeParse({ ...base, contentType: 'image/png' })
        .success,
    ).toBe(true);
    expect(
      uploadAssetRequestSchema.safeParse({
        ...base,
        contentType: 'application/pdf',
      }).success,
    ).toBe(false);
  });
});
