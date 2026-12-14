import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { fileURLToPath } from 'node:url';

export default defineConfig({
	plugins: [cloudflare()],
	resolve: {
		alias: {
			// Soft-cutover pin: Vite gets ?raw bodies; Node keeps hero-pin/index.js stub (#5157).
			'./hero-pin/index.js': fileURLToPath(new URL('./src/hero-pin/vite-bodies.js', import.meta.url)),
		},
	},
});
