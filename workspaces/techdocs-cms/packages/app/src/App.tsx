import { Navigate, Route } from 'react-router-dom';
import {
  CatalogEntityPage,
  CatalogIndexPage,
  catalogPlugin,
} from '@backstage/plugin-catalog';
import {
  TechDocsIndexPage,
  techdocsPlugin,
  TechDocsReaderPage,
} from '@backstage/plugin-techdocs';
import { TechDocsAddons } from '@backstage/plugin-techdocs-react';
import { searchPlugin } from '@backstage/plugin-search';
import { UserSettingsPage } from '@backstage/plugin-user-settings';
import { apis } from './apis';
import { entityPage } from './components/catalog/EntityPage';
import { Root } from './components/Root';

import {
  AlertDisplay,
  OAuthRequestDialog,
  SignInPage,
} from '@backstage/core-components';
import { createApp } from '@backstage/app-defaults';
import { AppRouter, FlatRoutes } from '@backstage/core-app-api';
import {
  techdocsCmsPlugin,
  TechDocsCmsEditAddon,
  TechDocsCmsInflightAddon,
  TechDocsCmsPage,
} from '@backstage-community/plugin-techdocs-cms';

const app = createApp({
  apis,
  // Registers the search API that the TechDocs reader's search box uses.
  plugins: [searchPlugin],
  bindRoutes({ bind }) {
    bind(catalogPlugin.externalRoutes, {
      viewTechDoc: techdocsPlugin.routes.docRoot,
    });
    bind(techdocsCmsPlugin.externalRoutes, {
      docs: techdocsPlugin.routes.docRoot,
    });
  },
  components: {
    SignInPage: props => (
      <SignInPage
        {...props}
        // Sign in as a guest. The CMS asks for GitHub or GitLab access
        // separately, in a popup, when you first save.
        providers={['guest']}
      />
    ),
  },
});

const routes = (
  <FlatRoutes>
    <Route path="/" element={<Navigate to="catalog" />} />
    <Route path="/catalog" element={<CatalogIndexPage />} />
    <Route
      path="/catalog/:namespace/:kind/:name"
      element={<CatalogEntityPage />}
    >
      {entityPage}
    </Route>
    <Route path="/docs" element={<TechDocsIndexPage />} />
    <Route
      path="/docs/:namespace/:kind/:name/*"
      element={<TechDocsReaderPage />}
    >
      <TechDocsAddons>
        <TechDocsCmsEditAddon />
        <TechDocsCmsInflightAddon />
      </TechDocsAddons>
    </Route>
    <Route path="/techdocs-cms" element={<TechDocsCmsPage />} />
    <Route path="/settings" element={<UserSettingsPage />} />
  </FlatRoutes>
);

export default app.createRoot(
  <>
    <AlertDisplay />
    <OAuthRequestDialog />
    <AppRouter>
      <Root>{routes}</Root>
    </AppRouter>
  </>,
);
