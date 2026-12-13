(function (global) {
	'use strict';

	/**
	 * W15 client stub — real Sentry SDK is loaded only in production builds.
	 * Never sends network traffic from this file; console.debug when DSN is present.
	 */
	const PulsoSentry = {
		captureMessage(message, context) {
			if (!global.__PL_SENTRY_DSN__) return;
			console.debug('[PulsoSentry]', message, context || '');
		},
		captureException(error, context) {
			if (!global.__PL_SENTRY_DSN__) return;
			console.debug('[PulsoSentry] exception', error, context || '');
		},
	};

	global.PulsoSentry = PulsoSentry;
})(typeof window !== 'undefined' ? window : globalThis);
