'use strict';
// Birthday show: a greeting card opens first, then shells burst into text and hearts.
// Depends on globals from script.js (Shell, Star, BurstFlash, COLOR, stageW, stageH, ...).
// Optional URL params: ?name=Chị Hà&from=Sơn

const Birthday = (() => {
	const TEXT_LIFE = 7500;      // ms the text stars live
	const TEXT_FLOAT = 1600;     // in the last N ms, the text is released and falls
	const SHOW_DURATION = 13000; // text phase length; auto-fire is held back until it ends

	const PALETTES = [
		[COLOR.Gold, COLOR.White],
		[COLOR.Red, COLOR.Purple, COLOR.Gold],
		[COLOR.Blue, COLOR.Green, COLOR.White],
		[COLOR.Purple, COLOR.White, COLOR.Gold],
	];

	// Filled by applyWish() once the link has been decoded (decoding is async).
	let LINES = null;
	let CARD = null;

	// A link made on create.html carries the whole greeting (?z=... or ?d=...).
	// Without one, the original greeting is shown (optional ?name=&from=).
	function applyWish(wish) {
		const params = new URLSearchParams(window.location.search);
		const TO = wish ? wish.to : (params.get('name') || 'Chị Hà').trim().slice(0, 24);
		const FROM = wish ? wish.from : (params.get('from') || 'Sơn').trim().slice(0, 16);
		const YOU = TO.toLowerCase().startsWith('chị') ? 'chị' : 'bạn';

		// `dense`: part of the line sampled with extra particles (and brighter colors) so it stands out.
		LINES = wish && wish.lines.length
			? wish.lines.map((text, i) => ({ text: text.toUpperCase(), colors: PALETTES[i % PALETTES.length] }))
			: [
				{
					text: `EM ${FROM.toUpperCase()} CHÚC MỪNG`,
					colors: PALETTES[0],
					dense: FROM.toUpperCase(),
					denseColors: [COLOR.White, COLOR.Gold, COLOR.White],
				},
				{ text: 'SINH NHẬT', colors: PALETTES[1] },
				{ text: TO.toUpperCase(), colors: PALETTES[2] },
			];

		CARD = wish
			? { title: wish.title || 'Chúc mừng sinh nhật', to: wish.to, msg: wish.msg, from: wish.from }
			: {
				title: 'Chúc mừng sinh nhật',
				to: TO,
				msg: `Chúc ${YOU} tuổi mới thật nhiều sức khỏe, luôn vui vẻ, xinh đẹp và hạnh phúc. Mọi điều tốt đẹp nhất đều đến với ${YOU}!`,
				from: `Em ${FROM}`,
			};
	}

	const wishReady = Wish.decode(window.location.search).then(applyWish, () => applyWish(null));

	const FONT = (size) => `900 ${size}px Arial, "Segoe UI", sans-serif`;
	const sampler = document.createElement('canvas');
	const sctx = sampler.getContext('2d', { willReadFrequently: true });

	function maxStarsPerLine() {
		if (isLowQuality) return 450;
		if (isHighQuality) return 1400;
		return 950;
	}

	// Pick a font size that lets every line fit in 90% of the stage width.
	function fitFontSize() {
		const size = Math.min(stageW * 0.12, stageH * 0.13);
		sctx.font = FONT(100);
		const widest = Math.max(...LINES.map(l => sctx.measureText(l.text).width));
		const fitSize = (stageW * 0.9) / widest * 100;
		return Math.max(18, Math.min(size, fitSize));
	}

	// Render a line to an offscreen canvas and return star positions (stage coords).
	// Points inside the `dense` substring are sampled finer and are not subject to the star limit.
	function textPoints(line, centerX, centerY, fontSize) {
		sctx.font = FONT(fontSize);
		const w = Math.ceil(sctx.measureText(line.text).width) + 8;
		const h = Math.ceil(fontSize * 1.4);
		sampler.width = w;
		sampler.height = h;
		sctx.font = FONT(fontSize);
		sctx.textBaseline = 'middle';
		sctx.fillStyle = '#fff';
		sctx.fillText(line.text, 4, h / 2);
		const data = sctx.getImageData(0, 0, w, h).data;

		// Horizontal pixel range of the dense substring.
		let denseFrom = -1, denseTo = -1;
		if (line.dense) {
			const idx = line.text.indexOf(line.dense);
			if (idx >= 0) {
				denseFrom = 4 + sctx.measureText(line.text.slice(0, idx)).width;
				denseTo = denseFrom + sctx.measureText(line.dense).width;
			}
		}
		const inDense = x => x >= denseFrom && x <= denseTo;
		const opaque = (x, y) => data[(y * w + x) * 4 + 3] > 128;
		const toStage = (x, y, dense) => ({ x: centerX - w / 2 + x, y: centerY - h / 2 + y, dense });

		const limit = maxStarsPerLine();
		let step = Math.max(2, Math.round(fontSize / 18));
		let points;
		do {
			points = [];
			for (let y = 0; y < h; y += step) {
				for (let x = 0; x < w; x += step) {
					if (!inDense(x) && opaque(x, y)) points.push(toStage(x, y, false));
				}
			}
			step++;
		} while (points.length > limit);

		if (denseFrom >= 0) {
			const denseStep = Math.max(1, Math.round(fontSize / 32));
			for (let y = 0; y < h; y += denseStep) {
				for (let x = Math.floor(denseFrom); x <= denseTo; x += denseStep) {
					if (opaque(x, y)) points.push(toStage(x, y, true));
				}
			}
		}
		return points;
	}

	// Heart outline, size = approximate half-width in px.
	function heartPoints(cx, cy, size, count) {
		const points = [];
		const k = size / 16;
		for (let i = 0; i < count; i++) {
			const t = (i / count) * PI_2;
			const x = 16 * Math.pow(Math.sin(t), 3);
			const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
			points.push({ x: cx + x * k, y: cy - y * k });
		}
		return points;
	}

	// Spawn stars at (x, y) that glide toward their target points and hang there.
	function burstToPoints(x, y, points, colors, opts = {}) {
		const life = opts.life || TEXT_LIFE;
		const sparkFreq = isLowQuality ? 700 : (isHighQuality ? 180 : 320);
		const pick = arr => arr[(Math.random() * arr.length) | 0];
		points.forEach(p => {
			let palette = colors;
			if (p.dense && opts.denseColors) palette = opts.denseColors;
			const color = pick(palette);
			// Speed is overwritten each frame by the target-seeking logic in update().
			const star = Star.add(x, y, color, 0, 0, life + Math.random() * 400);
			star.targetX = p.x;
			star.targetY = p.y;
			star.floatLife = opts.floatLife || TEXT_FLOAT;
			// Dense stars emit fewer sparks so they stay cheap despite their number.
			star.sparkFreq = p.dense ? sparkFreq * 3 : sparkFreq;
			star.sparkSpeed = 0.3;
			star.sparkLife = 380;
			star.sparkLifeVariation = 0.5;
			star.sparkColor = Math.random() < 0.5 ? COLOR.White : COLOR.Gold;
		});
		BurstFlash.add(x, y, 180);
		soundManager.playSound('burst', 1);
	}

	// Launch a comet from bottom (xRatio of stage width) that bursts near burstY and forms the shape.
	function launchShaped(xRatio, burstY, buildPoints, colors, opts) {
		const shell = new Shell(crysanthemumShell(1));
		shell.color = COLOR.Gold;
		shell.burst = (x, y) => burstToPoints(x, y, buildPoints(), colors, opts);
		// Invert Shell.launch() math so the burst happens at burstY.
		const minHeight = stageH - stageH * 0.45;
		const launchHeight = Math.min(1, Math.max(0, (minHeight - burstY) / (minHeight - 50)));
		shell.launch(xRatio, launchHeight);
	}

	let timers = [];
	function clearTimers() {
		timers.forEach(clearTimeout);
		timers = [];
	}
	function later(ms, fn) {
		timers.push(setTimeout(() => { if (isRunning()) fn(); }, ms));
	}

	function play() {
		if (!isRunning() || !LINES) return;
		clearTimers();
		// Hold back regular auto-fire until the text show is done.
		autoLaunchTime = SHOW_DURATION;
		playText();
	}

	// The greeting text, hearts, then a celebration volley.
	function playText() {
		const fontSize = fitFontSize();
		const lineGap = fontSize * 1.35;
		// Text block centered on screen.
		const blockTop = stageH * 0.5 - (LINES.length - 1) * lineGap / 2;

		LINES.forEach((line, i) => {
			const y = blockTop + i * lineGap;
			later(i * 450, () => launchShaped(
				0.5, y,
				() => textPoints(line, stageW / 2, y, fontSize),
				line.colors,
				{ denseColors: line.denseColors }
			));
		});

		// Hearts on both sides of the middle line, then a celebration volley.
		const heartSize = Math.min(stageW * 0.09, 110);
		const heartY = blockTop + Math.floor(LINES.length / 2) * lineGap;
		[0.12, 0.88].forEach((xr, i) => {
			later(2200 + i * 300, () => launchShaped(
				xr, heartY,
				() => heartPoints(stageW * xr, heartY, heartSize, isLowQuality ? 50 : 90),
				[COLOR.Red, COLOR.Purple],
				{ life: 4200 }
			));
		});

		later(7500, () => {
			[0.15, 0.5, 0.85].forEach((x, i) => {
				setTimeout(() => {
					const shell = new Shell(i === 1 ? crysanthemumShell(3) : ringShell(2));
					shell.launch(x, 0.85);
				}, i * 200);
			});
		});
	}

	// ---------- Music: "Happy Birthday" synthesized with Web Audio (no audio file needed) ----------
	const Music = (() => {
		const BEAT = 0.52; // seconds per beat
		const N = { F2: 87.31, G2: 98.0, C3: 130.81, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99 };
		// [note, startBeat, lengthInBeats]
		const MELODY = [
			['G4', 0, .75], ['G4', .75, .25], ['A4', 1, 1], ['G4', 2, 1], ['C5', 3, 1], ['B4', 4, 2],
			['G4', 6, .75], ['G4', 6.75, .25], ['A4', 7, 1], ['G4', 8, 1], ['D5', 9, 1], ['C5', 10, 2],
			['G4', 12, .75], ['G4', 12.75, .25], ['G5', 13, 1], ['E5', 14, 1], ['C5', 15, 1], ['B4', 16, 1], ['A4', 17, 2],
			['F5', 19, .75], ['F5', 19.75, .25], ['E5', 20, 1], ['C5', 21, 1], ['D5', 22, 1], ['C5', 23, 3],
		];
		const BASS = [
			['C3', 1, 3], ['G2', 4, 3], ['G2', 7, 3], ['C3', 10, 3], ['C3', 13, 3], ['F2', 16, 3],
			['C3', 19, 3], ['G2', 22, 1], ['C3', 23, 3],
		];
		const SONG_BEATS = 28;
		const REPEATS = 2;

		let ctx, master, muteWatch;

		function tone(freq, start, dur, type, vol) {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = type;
			osc.frequency.value = freq;
			gain.gain.setValueAtTime(0.0001, start);
			gain.gain.exponentialRampToValueAtTime(vol, start + 0.015);
			gain.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.25, dur * 1.25));
			osc.connect(gain).connect(master);
			osc.start(start);
			osc.stop(start + dur * 1.25 + 0.05);
		}

		// Must be called from a user gesture (click) so the browser allows audio.
		function play() {
			if (ctx) return;
			const AC = window.AudioContext || window.webkitAudioContext;
			if (!AC) return;
			ctx = new AC();
			master = ctx.createGain();
			master.gain.value = 0.8;
			master.connect(ctx.destination);

			const t0 = ctx.currentTime + 0.15;
			for (let r = 0; r < REPEATS; r++) {
				const base = t0 + r * SONG_BEATS * BEAT;
				MELODY.forEach(([n, b, len]) => {
					const s = base + b * BEAT;
					const d = len * BEAT;
					tone(N[n], s, d, 'triangle', 0.32);   // music-box body
					tone(N[n] * 2, s, d * 0.6, 'sine', 0.06); // bright overtone
				});
				BASS.forEach(([n, b, len]) => tone(N[n], base + b * BEAT, len * BEAT, 'sine', 0.18));
			}

			// Follow the app's sound toggle (speaker button).
			muteWatch = setInterval(() => {
				master.gain.setTargetAtTime(store.state.soundEnabled ? 0.8 : 0, ctx.currentTime, 0.05);
			}, 200);
			const total = (REPEATS * SONG_BEATS * BEAT + 1) * 1000;
			setTimeout(() => {
				clearInterval(muteWatch);
				ctx.close();
				ctx = null;
			}, total);
		}

		return { play };
	})();

	// ---------- Falling pink rose petals (own canvas overlay) ----------
	const Petals = (() => {
		const SHADES = [
			['#ffd3e6', '#f48fb8'],
			['#ffc2dc', '#ee6fa6'],
			['#ffe0ee', '#f7a1c8'],
			['#ffb8d6', '#e85d9a'],
		];
		let canvas, ctx, petals = [], raining = false, rafId = 0, lastT = 0, spawnAcc = 0;
		let W = 0, H = 0, dpr = 1;

		function resize() {
			dpr = Math.min(window.devicePixelRatio || 1, 2);
			W = window.innerWidth;
			H = window.innerHeight;
			canvas.width = W * dpr;
			canvas.height = H * dpr;
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		}

		function ensureCanvas() {
			if (canvas) return;
			canvas = document.createElement('canvas');
			canvas.className = 'petals-canvas';
			document.body.appendChild(canvas);
			ctx = canvas.getContext('2d');
			resize();
			window.addEventListener('resize', resize);
		}

		function makePetal(x, y, vx, vy) {
			const size = 14 + Math.random() * 16;
			return {
				x, y, vx, vy,
				size,
				rot: Math.random() * PI_2,
				vrot: (Math.random() - 0.5) * 3,
				flip: Math.random() * PI_2,           // 3D tumble phase
				vflip: 2 + Math.random() * 3,
				sway: Math.random() * PI_2,
				vsway: 1 + Math.random() * 1.5,
				shade: SHADES[(Math.random() * SHADES.length) | 0],
				alpha: 1,
			};
		}

		// Rose petal: rounded body with a small notch at the top.
		function drawPetal(p) {
			const w = p.size, h = p.size * 1.15;
			ctx.save();
			ctx.translate(p.x, p.y);
			ctx.rotate(p.rot);
			ctx.scale(Math.max(0.15, Math.abs(Math.cos(p.flip))), 1);
			ctx.globalAlpha = p.alpha;
			const g = ctx.createRadialGradient(-w * 0.1, -h * 0.1, w * 0.05, 0, 0, w * 0.75);
			g.addColorStop(0, p.shade[0]);
			g.addColorStop(1, p.shade[1]);
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.moveTo(0, -h * 0.32);
			ctx.bezierCurveTo(w * 0.18, -h * 0.55, w * 0.62, -h * 0.45, w * 0.55, -h * 0.05);
			ctx.bezierCurveTo(w * 0.5, h * 0.35, w * 0.15, h * 0.5, 0, h * 0.5);
			ctx.bezierCurveTo(-w * 0.15, h * 0.5, -w * 0.5, h * 0.35, -w * 0.55, -h * 0.05);
			ctx.bezierCurveTo(-w * 0.62, -h * 0.45, -w * 0.18, -h * 0.55, 0, -h * 0.32);
			ctx.fill();
			ctx.restore();
		}

		function frame(t) {
			const dt = Math.min(0.05, (t - lastT) / 1000 || 0);
			lastT = t;

			if (raining) {
				spawnAcc += dt * (IS_MOBILE ? 7 : 14); // petals per second from the top
				while (spawnAcc >= 1) {
					spawnAcc--;
					petals.push(makePetal(Math.random() * W, -30, (Math.random() - 0.3) * 30, 40 + Math.random() * 40));
				}
			}

			ctx.clearRect(0, 0, W, H);
			for (let i = petals.length - 1; i >= 0; i--) {
				const p = petals[i];
				// Air drag pulls burst velocity toward a gentle drift.
				p.vx += (12 - p.vx) * Math.min(1, dt * 1.2);
				p.vy += (55 - p.vy) * Math.min(1, dt * 1.2);
				p.sway += p.vsway * dt;
				p.x += (p.vx + Math.sin(p.sway) * 35) * dt;
				p.y += p.vy * dt;
				p.rot += p.vrot * dt;
				p.flip += p.vflip * dt;
				if (!raining) p.alpha -= dt * 0.25;
				if (p.y > H + 40 || p.alpha <= 0) {
					petals.splice(i, 1);
					continue;
				}
				drawPetal(p);
			}

			if (raining || petals.length) {
				rafId = requestAnimationFrame(frame);
			} else {
				rafId = 0;
				ctx.clearRect(0, 0, W, H);
			}
		}

		function loop() {
			if (!rafId) {
				lastT = performance.now();
				rafId = requestAnimationFrame(frame);
			}
		}

		// Petals spill out of (x, y) in all directions, then keep raining from the top.
		function burstFrom(x, y) {
			ensureCanvas();
			const count = IS_MOBILE ? 45 : 80;
			for (let i = 0; i < count; i++) {
				const a = Math.random() * PI_2;
				const v = 150 + Math.random() * 380;
				petals.push(makePetal(x, y, Math.cos(a) * v, Math.sin(a) * v - 120));
			}
			raining = true;
			loop();
		}

		// Stop spawning; remaining petals fade out as they fall.
		function stop() {
			raining = false;
		}

		return { burstFrom, stop };
	})();

	// ---------- UI ----------
	const stopBubble = el => ['pointerdown', 'mousedown', 'touchstart'].forEach(evt =>
		el.addEventListener(evt, e => e.stopPropagation())
	);

	function escapeHtml(s) {
		return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	}

	let replayBtn;
	function mountReplayButton() {
		replayBtn = document.createElement('button');
		replayBtn.type = 'button';
		replayBtn.className = 'birthday-btn hidden';
		replayBtn.textContent = '🎂 Bắn lại';
		replayBtn.title = 'Phím tắt: B';
		stopBubble(replayBtn);
		replayBtn.addEventListener('click', e => {
			e.stopPropagation();
			play();
		});
		const container = document.querySelector('.stage-container');
		container.insertBefore(replayBtn, container.querySelector('.menu'));

		// After the show, anyone who received the link can make their own.
		const createBtn = document.createElement('a');
		createBtn.className = 'birthday-btn birthday-btn--create hidden';
		createBtn.href = 'create.html';
		createBtn.textContent = '✏️ Tự viết';
		stopBubble(createBtn);
		createBtn.addEventListener('click', e => e.stopPropagation());
		container.insertBefore(createBtn, container.querySelector('.menu'));
		replayBtn.createBtn = createBtn;
	}

	// Greeting card: tap to open, then "Bắn pháo hoa" closes it and starts the show.
	function mountCard() {
		const overlay = document.createElement('div');
		overlay.className = 'bday-card-overlay';
		overlay.innerHTML = `
			<div class="bday-card" role="button" tabindex="0" aria-label="Mở thiệp">
				<div class="bday-card__inside">
					<div class="bday-card__title">${escapeHtml(CARD.title)}${CARD.to ? '<br>' + escapeHtml(CARD.to) : ''}! 🎂</div>
					${CARD.msg ? `<p class="bday-card__msg">${escapeHtml(CARD.msg).replace(/\n/g, '<br>')}</p>` : ''}
					${CARD.from ? `<div class="bday-card__from">— ${escapeHtml(CARD.from)} —</div>` : ''}
					<button type="button" class="bday-card__fire">🎆 Bắn pháo hoa</button>
				</div>
				<div class="bday-card__cover">
					<div class="bday-card__icon">🎁</div>
					<div class="bday-card__to">Gửi ${escapeHtml(CARD.to || 'bạn')}</div>
					<div class="bday-card__hint">Chạm để mở thiệp</div>
				</div>
			</div>
			<a class="bday-create-link" href="create.html">✏️ Tự viết thiệp của bạn</a>`;
		stopBubble(overlay);
		document.body.appendChild(overlay);

		const card = overlay.querySelector('.bday-card');
		const open = () => {
			if (card.classList.contains('open')) return;
			card.classList.add('open');
			// The first tap is a real user gesture, so audio can be unlocked here.
			toggleSound(true);
			Music.play();
			// Petals spill out of the card as it opens.
			const r = card.getBoundingClientRect();
			Petals.burstFrom(r.left + r.width / 2, r.top + r.height / 2);
		};
		card.addEventListener('click', open);
		card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') open(); });

		overlay.querySelector('.bday-card__fire').addEventListener('click', e => {
			e.stopPropagation();
			overlay.classList.add('closing');
			setTimeout(() => {
				overlay.remove();
				replayBtn.classList.remove('hidden');
				replayBtn.createBtn.classList.remove('hidden');
				play();
				// Let petals drift a little longer over the fireworks, then fade out.
				setTimeout(Petals.stop, 4000);
			}, 600);
		});
	}

	window.addEventListener('keydown', e => {
		if ((e.key === 'b' || e.key === 'B') && !document.querySelector('.bday-card-overlay')) play();
	});

	// Mount once script.js has finished init() (loading screen removed).
	const waitInit = setInterval(() => {
		if (!document.querySelector('.loading-init')) {
			clearInterval(waitInit);
			wishReady.then(() => {
				mountReplayButton();
				mountCard();
			});
		}
	}, 100);

	return { play };
})();
