import { createDevApp } from '@backstage/dev-utils';
import { techdocsCmsPlugin, TechDocsCmsPage } from '../src/plugin';

createDevApp()
  .registerPlugin(techdocsCmsPlugin)
  .addPage({
    element: <TechDocsCmsPage />,
    title: 'Root Page',
    path: '/techdocs-cms',
  })
  .render();
