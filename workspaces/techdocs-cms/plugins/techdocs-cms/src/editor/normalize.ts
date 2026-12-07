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
import { getSchema, type AnyExtension, type JSONContent } from '@tiptap/core';
import type { Normalize } from './model';

/** A {@link Normalize} for the given editor extensions. */
export function createNormalizer(extensions: AnyExtension[]): Normalize {
  const schema = getSchema(extensions);
  return json => schema.nodeFromJSON(json).toJSON() as JSONContent;
}
