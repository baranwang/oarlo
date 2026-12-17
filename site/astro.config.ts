import { defineConfig } from 'astro/config';
import nimbus from '@cloudflare/nimbus-docs';

const site = 'https://oarlo.baran.wang';

export default defineConfig({
  site,
  integrations: [nimbus({
    site,
    title: 'Oarlo',
    locale: 'zh-CN',
    search: false,
    sidebar: {
      scope: 'section',
      items: [
        { label: '文档', autogenerate: { directory: 'docs' } },
        { label: 'Docs', autogenerate: { directory: 'en/docs' } },
      ],
    },
  }, { validateMdx: false, icons: false })],
});
