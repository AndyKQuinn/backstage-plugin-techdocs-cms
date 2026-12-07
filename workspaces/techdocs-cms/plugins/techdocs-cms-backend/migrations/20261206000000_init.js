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

// @ts-check

/**
 * @param {import('knex').Knex} knex
 */
exports.up = async function up(knex) {
  await knex.schema.createTable('techdocs_cms_changesets', table => {
    table.comment("A user's rolling set of edits to one docs site");
    table.string('id').primary().notNullable();
    table.string('user_ref').notNullable();
    table.string('repo_host').notNullable();
    table.string('repo').notNullable().comment('Upstream project path');
    table.string('mkdocs_path').notNullable();
    table.string('entity_ref').notNullable();
    table.string('strategy').notNullable().comment('fork | branch');
    table.string('target_repo').nullable().comment('Fork or upstream path');
    table.string('branch').notNullable();
    table.string('base_sha').notNullable();
    table.string('last_cms_commit_sha').nullable();
    table.string('status').notNullable();
    table.integer('revision').notNullable().defaultTo(0);
    table.boolean('draft').notNullable().defaultTo(true);
    table.boolean('out_of_date').notNullable().defaultTo(false);
    table
      .boolean('unsaved')
      .notNullable()
      .defaultTo(false)
      .comment('Files staged since the last save');
    table.integer('mr_iid').nullable();
    table.string('mr_url', 1024).nullable();
    table.string('title').nullable();
    table.dateTime('created_at').notNullable();
    table.dateTime('updated_at').notNullable();
    table.index(
      ['user_ref', 'repo_host', 'repo', 'mkdocs_path'],
      'techdocs_cms_cs_site_idx',
    );
    table.index(['repo_host', 'repo', 'status'], 'techdocs_cms_cs_repo_idx');
  });

  await knex.schema.createTable('techdocs_cms_changeset_files', table => {
    table.comment('Staged file contents of a change set');
    table
      .string('changeset_id')
      .notNullable()
      .references('id')
      .inTable('techdocs_cms_changesets')
      .onDelete('CASCADE');
    table.string('path', 1024).notNullable();
    table.string('action').notNullable().comment('upsert | delete | move');
    table.string('previous_path', 1024).nullable();
    table.text('content', 'longtext').nullable();
    table.string('encoding').nullable();
    table
      .string('base_sha', 64)
      .nullable()
      .comment('Upstream commit the content was written against');
    table.primary(['changeset_id', 'path']);
  });

  await knex.schema.createTable('techdocs_cms_inflight_mrs', table => {
    table.comment('Open merge requests that touch docs');
    table.string('id').primary().notNullable().comment('host/repo!iid');
    table.string('repo_host').notNullable();
    table.string('repo').notNullable();
    table.integer('iid').notNullable();
    table.string('title', 1024).notNullable();
    table.string('author_username').notNullable();
    table.string('author_name').nullable();
    table.string('author_avatar', 1024).nullable();
    table.string('url', 1024).notNullable();
    table.boolean('draft').notNullable().defaultTo(false);
    table.string('head_sha').nullable();
    table.boolean('from_cms').notNullable().defaultTo(false);
    table.text('paths', 'longtext').notNullable().comment('JSON array');
    table.dateTime('mr_updated_at').notNullable();
    table.dateTime('indexed_at').notNullable();
    table.index(['repo_host', 'repo'], 'techdocs_cms_mr_repo_idx');
  });

  await knex.schema.createTable('techdocs_cms_repo_index_state', table => {
    table.comment('Freshness of the MR index per repository');
    table.string('repo_host').notNullable();
    table.string('repo').notNullable();
    table.dateTime('last_indexed_at').nullable();
    table.dateTime('last_activity_at').nullable();
    table.primary(['repo_host', 'repo']);
  });

  await knex.schema.createTable('techdocs_cms_presence', table => {
    table.comment('Users currently editing a page');
    table.string('user_ref').notNullable();
    table.string('entity_ref').notNullable();
    table.string('path', 1024).notNullable();
    table.string('display_name').nullable();
    table.dateTime('last_seen').notNullable();
    table.primary(['user_ref', 'entity_ref', 'path']);
    table.index(['entity_ref'], 'techdocs_cms_presence_entity_idx');
  });
};

/**
 * @param {import('knex').Knex} knex
 */
exports.down = async function down(knex) {
  await knex.schema.dropTable('techdocs_cms_presence');
  await knex.schema.dropTable('techdocs_cms_repo_index_state');
  await knex.schema.dropTable('techdocs_cms_inflight_mrs');
  await knex.schema.dropTable('techdocs_cms_changeset_files');
  await knex.schema.dropTable('techdocs_cms_changesets');
};
