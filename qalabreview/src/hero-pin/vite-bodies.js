/* Soft-cutover bodies for #5157 until Pages catches the PR. Vite ?raw → Worker bundle. */
import entryMotionJs from './qa-review-entry-motion.js?raw';
import entryMotionCss from './qa-review-entry-motion.css?raw';
import entryPhrasesJs from './qa-review-entry-phrases.js?raw';
import sceneJs from './scene.js?raw';
import visualCss from './qa-review-visual.css?raw';
import landingBootJs from './landing-boot.js?raw';

export const HERO_PIN_BODIES = {
	'/js/qa-review-entry-motion.js': entryMotionJs,
	'/js/qa-review-entry-phrases.js': entryPhrasesJs,
	'/css/qa-review-entry-motion.css': entryMotionCss,
	'/js/url-review-hero/scene.js': sceneJs,
	'/css/qa-review-visual.css': visualCss,
	'/js/url-review-hero/landing-boot.js': landingBootJs,
};
