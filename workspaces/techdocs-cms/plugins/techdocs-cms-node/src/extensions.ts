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
import { createExtensionPoint } from '@backstage/backend-plugin-api';
import type { FeatureDetector } from '@backstage-community/plugin-techdocs-cms-common';
import type { ScmProvider } from './scm';

/**
 * Lets backend modules add SCM providers to the TechDocs CMS.
 *
 * @public
 */
export interface TechDocsCmsScmProviderExtensionPoint {
  addScmProvider(...providers: ScmProvider[]): void;
}

/**
 * Extension point for SCM providers.
 *
 * @public
 */
export const techdocsCmsScmProviderExtensionPoint =
  createExtensionPoint<TechDocsCmsScmProviderExtensionPoint>({
    id: 'techdocs-cms.scm-providers',
  });

/**
 * Lets backend modules add feature detectors that put custom flags on a docs
 * site's feature profile.
 *
 * @public
 */
export interface TechDocsCmsFeatureDetectorExtensionPoint {
  addFeatureDetector(...detectors: FeatureDetector[]): void;
}

/**
 * Extension point for feature detectors.
 *
 * @public
 */
export const techdocsCmsFeatureDetectorExtensionPoint =
  createExtensionPoint<TechDocsCmsFeatureDetectorExtensionPoint>({
    id: 'techdocs-cms.feature-detectors',
  });
