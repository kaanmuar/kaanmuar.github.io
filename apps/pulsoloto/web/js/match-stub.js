(function (global) {
	'use strict';

	function countMainHits(ticketMain, drawMain) {
		const drawSet = new Set(drawMain);
		return ticketMain.filter((n) => drawSet.has(n)).length;
	}

	function compare(ticket, draw) {
		if (!ticket?.main?.length || !draw?.main?.length) {
			return { status: 'invalid', label: 'Faltan números para comparar.' };
		}
		const hits = countMainHits(ticket.main, draw.main);
		const exact =
			hits === ticket.main.length && hits === draw.main.length && ticket.main.every((n, i) => n === draw.main[i]);
		const bonusHit = ticket.bonus != null && draw.bonus != null && ticket.bonus === draw.bonus;
		if (exact && (ticket.bonus == null || bonusHit)) {
			return {
				status: 'exact',
				hits,
				bonusHit,
				label: 'Coincidencia exacta (demo) — números principales iguales al sorteo mock.',
			};
		}
		if (hits >= Math.max(2, ticket.main.length - 1) || (hits >= 3 && ticket.main.length >= 5)) {
			return {
				status: 'near',
				hits,
				bonusHit,
				label: `Cerca (demo): ${hits} acierto(s) en principales${bonusHit ? ' + complementario' : ''}.`,
			};
		}
		return {
			status: 'miss',
			hits,
			bonusHit,
			label: `Sin premio mock: ${hits} acierto(s) en principales.`,
		};
	}

	function compareToLastDraw(ticket, lotteryId) {
		const lot = global.PulsoHub && lotteryId ? global.PulsoHub.getLottery(lotteryId) : null;
		const draw = lot && global.PulsoHub ? global.PulsoHub.mockLastDraw(lot) : { main: [5, 12, 23, 31, 40], bonus: 8 };
		return { ...compare(ticket, draw), draw };
	}

	global.PulsoMatch = {
		compare,
		compareToLastDraw,
		countMainHits,
	};
})(typeof window !== 'undefined' ? window : globalThis);
