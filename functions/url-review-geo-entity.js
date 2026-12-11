'use strict';

/* GEO Organization/Person entity findings (#4972 / #4904): completeness vs social profiles. */

const { say, some } = require('./url-review-findings-en');
const { hostOf } = require('./url-review-seo');

const ENTITY_TYPES =
	/^(\w*Organization|Corporation|LocalBusiness|Person|NGO|Store|Restaurant|ProfessionalService|OnlineBusiness)$/;

function normal(value) {
	try {
		const url = new URL(value);
		url.hash = '';
		let path = url.pathname.replace(/\/index\.html?$/i, '/');
		if (path.length > 1) path = path.replace(/(?<!\/)\/+$/, '');
		return url.protocol + '//' + url.host.toLowerCase() + path + url.search;
	} catch (error) {
		return String(value || '');
	}
}

function pathOf(value) {
	try {
		const url = new URL(value);
		return url.pathname + url.search;
	} catch (error) {
		return String(value || '');
	}
}

function isEntity(item) {
	return (item.types || []).some((type) => ENTITY_TYPES.test(type));
}

function resolveEntity({ home, read, face }) {
	const homeSchema = (face.schema && face.schema.items) || [];
	const entityPage = homeSchema.some(isEntity)
		? home
		: (read || []).find((page) => ((page.inspect.schema && page.inspect.schema.items) || []).some(isEntity));
	const entity = entityPage
		? ((entityPage.inspect.schema && entityPage.inspect.schema.items) || []).find(isEntity)
		: null;
	return {
		entity,
		entityPage: entityPage || null,
		socialLinks: (face && face.socialLinks) || [],
	};
}

function findings(input, add) {
	const { home, read, face } = input || {};
	const { entity, entityPage, socialLinks } = resolveEntity({ home, read, face });
	if (entity) {
		const missing = ['name', 'url', ['logo', 'image'], 'sameAs']
			.filter((prop) =>
				Array.isArray(prop) ? !prop.some((one) => entity.props.indexOf(one) !== -1) : entity.props.indexOf(prop) === -1
			)
			.map((prop) => (Array.isArray(prop) ? { items: prop, join: 'or' } : prop));
		const unlisted = socialLinks.filter((link) => (entity.sameAs || []).map(normal).indexOf(normal(link)) === -1);
		const type = entity.types[0];
		if (missing.length || unlisted.length) {
			add(
				'GEO',
				'pass',
				'info',
				'geo-entity-present',
				say('geo-entity-present.title', { type }),
				say('geo-entity-present.evidence', { path: pathOf(entityPage.url) }),
				'',
				{ cases: ['GEO-04'] }
			);
			add(
				'GEO',
				'risk',
				'low',
				'geo-entity',
				say('geo-entity.title', { type }),
				say('geo-entity.evidence', {
					lacks: missing.length ? say('geo-entity.lacks', { props: { items: missing } }) : '',
					unlisted: unlisted.length
						? say('geo-entity.unlisted', { n: unlisted.length, hosts: some(unlisted.map(hostOf), 3) })
						: '',
				}),
				say('geo-entity.fix'),
				{ effort: 'minutes' }
			);
		} else {
			add(
				'GEO',
				'pass',
				'info',
				'geo-entity',
				say('geo-entity.pass.title', { type }),
				say('geo-entity.pass.evidence'),
				'',
				{ cases: ['GEO-04'] }
			);
		}
	} else {
		add(
			'GEO',
			'risk',
			'medium',
			'geo-entity',
			say('geo-entity.none.title'),
			say('geo-entity.none.evidence', {
				profiles: socialLinks.length ? say('geo-entity.profiles', { n: socialLinks.length }) : '',
			}),
			say('geo-entity.none.fix'),
			{ cases: ['GEO-04'], effort: 'minutes' }
		);
	}
	return { entity, entityPage, socialLinks };
}

module.exports = {
	ENTITY_TYPES,
	isEntity,
	resolveEntity,
	findings,
	normal,
	pathOf,
};