(function () {
	'use strict';

	const params = new URLSearchParams(location.search);
	const id = String(params.get('share') || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const token = String(params.get('token') || '').slice(0, 200);
	const status = document.getElementById('status');
	const endpoint = (function () {
		const host = location.hostname;
		if (host === 'localhost' || host === '127.0.0.1') {
			return 'http://127.0.0.1:5001/kaanmuar/us-central1/reviewUrl';
		}
		return 'https://us-central1-kaanmuar.cloudfunctions.net/reviewUrl';
	})();

	if (!status) return;

	if (!id || !token) {
		status.textContent = 'This link is missing the report id or share token.';
		status.className = 'status error';
		return;
	}

	fetch(endpoint + '/review/agency-brief?id=' + encodeURIComponent(id) + '&token=' + encodeURIComponent(token), {
		credentials: 'omit',
	})
		.then(function (res) {
			return res.json().then(function (body) {
				return { res: res, body: body };
			});
		})
		.then(function (pair) {
			if (!pair.res.ok || !pair.body.html) throw new Error(pair.body.error || 'Brief not found.');
			document.open();
			document.write(pair.body.html);
			document.close();
		})
		.catch(function (error) {
			status.textContent = error && error.message ? error.message : 'The brief did not load.';
			status.className = 'status error';
		});
})();