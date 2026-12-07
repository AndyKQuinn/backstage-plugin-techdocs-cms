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
import { mkdtempSync, promises as fs, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ScmProvider } from '@backstage-community/plugin-techdocs-cms-node';
import { LocalGitScmProvider } from './LocalGitScmProvider';

const user = { kind: 'user', token: 'local' } as const;

describe('LocalGitScmProvider', () => {
  let folder: string;
  // Called the way the CMS calls it: through the interface, with credentials.
  let provider: LocalGitScmProvider & ScmProvider;

  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'cms-local-'));
    folder = join(root, 'my docs');
    mkdirSync(join(folder, 'docs'), { recursive: true });
    writeFileSync(join(folder, 'mkdocs.yml'), 'site_name: x\n');
    writeFileSync(join(folder, 'docs', 'index.md'), '# Home\n');
    provider = new LocalGitScmProvider({
      dataDir: join(root, 'data'),
      reviewUrl: 'http://localhost:3000/techdocs-cms',
    });
  });

  const repoOf = () =>
    provider.parseUrl(`file://local${encodeURI(folder)}`)!.repo;

  it('maps a local folder URL to a repo', () => {
    expect(provider.supportsHost('local')).toBe(true);
    expect(provider.supportsHost('github.com')).toBe(false);
    expect(provider.folderOf(repoOf())).toBe(folder);
  });

  it('snapshots the folder as main and follows changes on disk', async () => {
    const repo = repoOf();
    const first = await provider.getBranchHead(repo, 'main', user);
    expect(await provider.getBranchHead(repo, 'main', user)).toBe(first);
    const file = await provider.readFile(repo, 'docs/index.md', first!, user);
    expect(file?.content).toBe('# Home\n');

    writeFileSync(join(folder, 'docs', 'index.md'), '# Home 2\n');
    const second = await provider.getBranchHead(repo, 'main', user);
    expect(second).not.toBe(first);
    expect(await provider.compare(repo, first!, second!, user)).toEqual([
      'docs/index.md',
    ]);
  });

  it('saves to a branch and opens a review without touching the folder', async () => {
    const repo = repoOf();
    const main = (await provider.getBranchHead(repo, 'main', user))!;
    const head = await provider.writeBranch(
      {
        target: repo,
        branch: 'docs/edit',
        startSha: main,
        message: 'Edit docs',
        actions: [
          { action: 'update', path: 'docs/index.md', content: '# Edited\n' },
          { action: 'create', path: 'docs/new.md', content: '# New\n' },
        ],
      },
      user,
    );
    expect(await provider.getBranchHead(repo, 'docs/edit', user)).toBe(head);
    expect(
      (await provider.listTree(repo, head, 'docs', user)).map(e => e.path),
    ).toEqual(['docs/index.md', 'docs/new.md']);
    expect(await fs.readFile(join(folder, 'docs', 'index.md'), 'utf8')).toBe(
      '# Home\n',
    );

    const mr = await provider.createMergeRequest(
      {
        source: repo,
        sourceBranch: 'docs/edit',
        target: repo,
        targetBranch: 'main',
        title: 'Edit docs',
        description: '',
        draft: true,
      },
      user,
    );
    expect(mr).toMatchObject({
      iid: 1,
      state: 'open',
      draft: true,
      headSha: head,
    });
    expect(await provider.getMergeRequestPaths(repo, 1, user)).toEqual([
      'docs/index.md',
      'docs/new.md',
    ]);
    expect(await provider.listOpenMergeRequests(repo, user)).toHaveLength(1);

    // Applying the branch to the folder counts as merging it.
    writeFileSync(join(folder, 'docs', 'index.md'), '# Edited\n');
    writeFileSync(join(folder, 'docs', 'new.md'), '# New\n');
    expect((await provider.getMergeRequest(repo, 1, user))?.state).toBe(
      'merged',
    );
    expect(await provider.listOpenMergeRequests(repo, user)).toHaveLength(0);
  });

  it('closes reviews and deletes branches', async () => {
    const repo = repoOf();
    const main = (await provider.getBranchHead(repo, 'main', user))!;
    await provider.writeBranch(
      {
        target: repo,
        branch: 'b',
        startSha: main,
        message: 'm',
        actions: [{ action: 'delete', path: 'docs/index.md' }],
      },
      user,
    );
    await provider.createMergeRequest(
      {
        source: repo,
        sourceBranch: 'b',
        target: repo,
        targetBranch: 'main',
        title: 't',
        description: '',
        draft: true,
      },
      user,
    );
    const closed = await provider.updateMergeRequest(
      repo,
      1,
      { state: 'close', draft: false },
      user,
    );
    expect(closed).toMatchObject({ state: 'closed', draft: false });
    await provider.deleteBranch(repo, 'b', user);
    expect(await provider.getBranchHead(repo, 'b', user)).toBeUndefined();
  });
});
