/**
 * Canonical mailbox for free-tier keys (#5301): stop +alias and Gmail-dot farming of
 * soft-preview quotas, STUDENT coupons, and free-run lists.
 *
 * Does not change the signed-in address shown to the person or stored on the account —
 * only the keys used to count free quotas and per-email coupon uses.
 */
function canonicalEmail(email) {
	const raw = String(email || '')
		.trim()
		.toLowerCase();
	if (!raw || raw.length > 160 || raw.indexOf('@') === -1) return '';
	const at = raw.lastIndexOf('@');
	let local = raw.slice(0, at);
	let host = raw.slice(at + 1);
	if (!local || !host || local.indexOf('..') !== -1 || host.indexOf('..') !== -1) return '';
	const plus = local.indexOf('+');
	if (plus !== -1) local = local.slice(0, plus);
	if (!local) return '';
	if (host === 'googlemail.com') host = 'gmail.com';
	if (host === 'gmail.com') local = local.replace(/\./g, '');
	if (!local) return '';
	return local + '@' + host;
}

module.exports = { canonicalEmail };
