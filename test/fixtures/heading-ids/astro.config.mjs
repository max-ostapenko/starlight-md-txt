import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { satteri } from '@astrojs/markdown-satteri';
import starlightMdTxt from 'starlight-md-txt';

export default defineConfig({
  markdown: { processor: satteri({ features: { headingAttributes: true } }) },
  integrations: [starlight({ title: 'Heading IDs test', plugins: [starlightMdTxt()] })],
});
