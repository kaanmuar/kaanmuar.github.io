'use strict';

/* HSTS fix-diff path/content heuristics from passive review signals (#4868 / #4854).
   Confidence is never "certain" — Server headers are spoofable; platform fingerprints are hints only. */

const PLATFORM_FINGERPRINT = new Set(['netlify', 'cloudflare', 'vercel', 'firebase hosting', 'github pages']);

function hostingKey(fixkit) {
	return String((fixkit && fixkit.hosting) || '')
		.trim()
		.toLowerCase();
}

function hstsHeaderValue(fixkit) {
	const headers = Array.isArray(fixkit && fixkit.headers) ? fixkit.headers : [];
	const row = headers.find((item) => item.name === 'Strict-Transport-Security');
	return (row && row.value) || 'max-age=31536000; includeSubDomains';
}

function quotedHeaderValue(value) {
	return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function quotedJsSingleQuoted(value) {
	return String(value)
		.replace(/\\/g, '\\\\')
		.replace(/'/g, "\\'")
		.replace(/\r/g, '\\r')
		.replace(/\n/g, '\\n');
}

function hasNextStyleMiddleware(technologies) {
	const names = (technologies || []).map((item) => String(item.name || '').toLowerCase());
	return names.some((name) => /next(\.js)?/.test(name) || name.includes('nuxt'));
}

/**
 * @returns {{ path: string, confidence: 'medium'|'low', hosting: string, rationale: string }}
 */
function pickHstsGitTarget(fixkit, options) {
	const opts = options || {};
	const key = hostingKey(fixkit);
	const label = String((fixkit && fixkit.hosting) || '').trim() || key;
	if (key === 'netlify' || key === 'cloudflare' || key === 'github pages') {
		return {
			path: 'public/_headers',
			confidence: 'medium',
			hosting: label,
			rationale: 'Platform fingerprint from the review (not verified in your repo).',
		};
	}
	if (key === 'vercel') {
		if (hasNextStyleMiddleware(opts.technologies) && fixkit && fixkit.helmet) {
			return {
				path: 'middleware.ts',
				confidence: 'medium',
				hosting: label,
				rationale: 'Vercel plus a Next-style stack hint; middleware is a common header surface.',
			};
		}
		return {
			path: 'vercel.json',
			confidence: 'medium',
			hosting: label,
			rationale: 'Platform fingerprint from the review (merge into your existing vercel.json).',
		};
	}
	if (key === 'firebase hosting') {
		return {
			path: 'firebase.json',
			confidence: 'medium',
			hosting: label,
			rationale: 'Platform fingerprint from the review (merge into hosting.headers).',
		};
	}
	if (key === 'nginx') {
		return {
			path: 'nginx/site.conf',
			confidence: 'low',
			hosting: label || 'nginx',
			rationale: 'Server header suggested nginx (spoofable; confirm in your infra).',
		};
	}
	if (key === 'apache') {
		return {
			path: '.htaccess',
			confidence: 'low',
			hosting: label || 'Apache',
			rationale: 'Server header suggested Apache (spoofable; confirm in your infra).',
		};
	}
	if (fixkit && fixkit.helmet) {
		return {
			path: 'middleware/security-headers.js',
			confidence: 'low',
			hosting: label || 'unknown',
			rationale: 'No hosting fingerprint; generic Node/helmet template.',
		};
	}
	return {
		path: 'public/_headers',
		confidence: 'low',
		hosting: label || 'unknown',
		rationale: 'Hosting unknown; generic static or CDN headers file.',
	};
}

function hstsAfterText(fixkit, target) {
	const value = hstsHeaderValue(fixkit);
	const path = target && target.path;
	if (path === 'public/_headers') {
		return '/*\n  Strict-Transport-Security: ' + value + '\n';
	}
	if (path === 'vercel.json') {
		const block = {
			headers: [
				{
					source: '/(.*)',
					headers: [{ key: 'Strict-Transport-Security', value }],
				},
			],
		};
		return (
			'// Merge this object into your existing vercel.json (do not replace the whole file).\n' +
			JSON.stringify(block, null, 2) +
			'\n'
		);
	}
	if (path === 'firebase.json') {
		const block = {
			hosting: {
				headers: [
					{
						source: '**',
						headers: [{ key: 'Strict-Transport-Security', value }],
					},
				],
			},
		};
		return (
			'// Merge hosting.headers into your existing firebase.json.\n' +
			JSON.stringify(block, null, 2) +
			'\n'
		);
	}
	if (path === 'nginx/site.conf') {
		return (
			'# Merge into the server block that terminates HTTPS.\n' +
			'add_header Strict-Transport-Security "' +
			quotedHeaderValue(value) +
			'" always;\n'
		);
	}
	if (path === '.htaccess') {
		return (
			'<IfModule mod_headers.c>\n' +
			'  Header always set Strict-Transport-Security "' +
			quotedHeaderValue(value) +
			'"\n' +
			'</IfModule>\n'
		);
	}
	if (path === 'middleware.ts') {
		return (
			'// Merge into middleware.ts on Vercel / Next.js.\n' +
			"import { NextResponse } from 'next/server';\n" +
			"import type { NextRequest } from 'next/server';\n\n" +
			'export function middleware(request: NextRequest) {\n' +
			'  const response = NextResponse.next();\n' +
			"  response.headers.set('Strict-Transport-Security', '" +
			quotedJsSingleQuoted(value) +
			"');\n" +
			'  return response;\n' +
			'}\n'
		);
	}
	const helmet = String((fixkit && fixkit.helmet) || '').trim();
	if (helmet) return helmet.endsWith('\n') ? helmet : helmet + '\n';
	return (
		'// npm install helmet\n' +
		'const helmet = require("helmet");\n' +
		'app.use(helmet({ strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true } }));\n'
	);
}

function confidenceNote(target) {
	const t = target || {};
	const conf = t.confidence === 'medium' ? 'medium' : 'low';
	return (
		'Path ' +
		(t.path || 'unknown') +
		' (' +
		conf +
		' confidence' +
		(t.hosting && t.hosting !== 'unknown' ? '; ' + t.hosting : '') +
		'). ' +
		(t.rationale || '')
	);
}

function isPlatformFingerprint(hostingKeyNormalized) {
	return PLATFORM_FINGERPRINT.has(hostingKeyNormalized);
}

/**
 * @returns {{ path: string, after: string, target: object, confidenceNote: string }}
 */
function buildHstsFixDiff(fixkit, options) {
	const target = pickHstsGitTarget(fixkit, options);
	let after = hstsAfterText(fixkit, target).trim();
	if (after && !after.endsWith('\n')) after += '\n';
	return {
		path: target.path,
		after,
		target,
		confidenceNote: confidenceNote(target),
	};
}

module.exports = {
	hstsHeaderValue,
	pickHstsGitTarget,
	hstsAfterText,
	confidenceNote,
	buildHstsFixDiff,
	isPlatformFingerprint,
	hostingKey,
};