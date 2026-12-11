import { bindings, defineConfig, triggers } from 'cf/config';

// Product home (#5148): outreach landings plus same-origin proxy of review HTML/JS/CSS/assets.
export default defineConfig({
	worker: {
		name: 'qalabreview',
		entrypoint: './src/index.js',
		compatibilityDate: '2026-10-27',
		// One data point per short-link click by visitor country (#3281, src/clicks.js); Jarvis reads it over the SQL API.
		env: {
			CLICKS: bindings.analyticsEngineDataset({ name: 'qalabreview_clicks' }),
		},
		triggers: [
			triggers.fetch({ pattern: 'qalabreview.com/*', zone: 'qalabreview.com' }),
			triggers.fetch({ pattern: 'www.qalabreview.com/*', zone: 'qalabreview.com' }),
		],
	},
});
