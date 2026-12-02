'use strict';
// Shared by index.html (birthday.js) and create.html: packs a greeting into the URL
// so a link carries everything and no server is needed.
// Shape: { to, from, title, msg, lines: [string] }
//
// Link formats:
//   ?z=...  compressed (current): fields joined by \x1f, deflate-raw, base64url
//   ?d=...  legacy: JSON, base64url (still readable)

const Wish = (() => {
	const LIMITS = { to: 24, from: 24, title: 40, msg: 300, line: 22, lines: 4 };
	const SEP = '\x1f';
	const canCompress = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

	function bytesToBase64Url(bytes) {
		let bin = '';
		bytes.forEach(b => { bin += String.fromCharCode(b); });
		return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	}

	function base64UrlToBytes(s) {
		const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
		const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
		return Uint8Array.from(bin, c => c.charCodeAt(0));
	}

	async function pipe(bytes, stream) {
		const out = new Blob([bytes]).stream().pipeThrough(stream);
		return new Uint8Array(await new Response(out).arrayBuffer());
	}

	// Control characters are removed so the separator can never appear inside a field.
	const stripCtl = s => s.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '');
	const clean = (v, max) => (typeof v === 'string' ? stripCtl(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');

	// Trim and cap every field; drop empty lines.
	function normalize(raw) {
		const w = raw || {};
		return {
			to: clean(w.to, LIMITS.to),
			from: clean(w.from, LIMITS.from),
			title: clean(w.title, LIMITS.title),
			msg: typeof w.msg === 'string' ? stripCtl(w.msg).trim().slice(0, LIMITS.msg) : '',
			lines: (Array.isArray(w.lines) ? w.lines : [])
				.map(l => clean(l, LIMITS.line))
				.filter(Boolean)
				.slice(0, LIMITS.lines),
		};
	}

	// Returns the query string (without "?") for a wish.
	async function encode(wish) {
		const w = normalize(wish);
		if (canCompress) {
			const packed = [w.to, w.from, w.title, w.msg, ...w.lines].join(SEP);
			const z = await pipe(new TextEncoder().encode(packed), new CompressionStream('deflate-raw'));
			return 'z=' + bytesToBase64Url(z);
		}
		const json = JSON.stringify({ t: w.to, f: w.from, h: w.title, m: w.msg, l: w.lines });
		return 'd=' + bytesToBase64Url(new TextEncoder().encode(json));
	}

	// Reads the wish from a query string; null when missing or corrupt.
	async function decode(search) {
		const params = new URLSearchParams(search);
		try {
			const z = params.get('z');
			if (z && canCompress) {
				const bytes = await pipe(base64UrlToBytes(z), new DecompressionStream('deflate-raw'));
				const [to, from, title, msg, ...lines] = new TextDecoder().decode(bytes).split(SEP);
				return normalize({ to, from, title, msg, lines });
			}
			const d = params.get('d');
			if (d) {
				const o = JSON.parse(new TextDecoder().decode(base64UrlToBytes(d)));
				return normalize({ to: o.t, from: o.f, title: o.h, msg: o.m, lines: o.l });
			}
		} catch (e) {
			// Corrupt link: fall through to null.
		}
		return null;
	}

	// Link to the show page next to the current page.
	async function buildLink(wish) {
		const url = new URL('index.html', window.location.href);
		url.search = '?' + await encode(wish);
		url.hash = '';
		return url.href;
	}

	return { LIMITS, encode, decode, normalize, buildLink };
})();
