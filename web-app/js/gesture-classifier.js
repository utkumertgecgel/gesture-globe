/**
 * GestureClassifier v5 — Sanal Joystick + 👍/👎 Zoom + İşaret Parmağı Ülke Seçimi
 *
 * Tüm hareketler Google MediaPipe GestureRecognizer'ın yerleşik yüksek doğruluklu sınıflarıdır
 * + 2D en-boy oranlı geometrik destek (Z derinlik gürültüsünden tamamen arındırılmış):
 *
 *   open_palm   -> ✋ Sanal Joystick: el ortada durur, hafif sağ/sol/yukarı/aşağı tutunca kesintisiz döner
 *   thumb_up    -> 👍 Yakınlaş (Zoom In) — pürüzsüz sürekli yakınlaştırma
 *   thumb_down  -> 👎 Uzaklaş (Zoom Out) — pürüzsüz sürekli uzaklaştırma
 *   point       -> ☝️ İşaret Parmağı — küreyi sabitler, lazer imleç ile ülke seçer
 *   fist        -> ✊ Yumruk — anında fren / durdur
 *   two_hands   -> ⚠️ Çift el algılandı (tek el uyarısı)
 *   none        -> Nötr / el yok
 */

class OneEuroFilter1D {
    constructor(minCutoff = 1.4, beta = 0.04, dCutoff = 1.0) {
        this.minCutoff = minCutoff;
        this.beta = beta;
        this.dCutoff = dCutoff;
        this.xPrev = null;
        this.dxPrev = 0;
        this.tPrev = null;
    }

    reset() {
        this.xPrev = null;
        this.dxPrev = 0;
        this.tPrev = null;
    }

    _alpha(cutoff, dt) {
        const tau = 1.0 / (2 * Math.PI * cutoff);
        return 1.0 / (1.0 + tau / dt);
    }

    filter(x, timestampMs) {
        if (this.xPrev === null || this.tPrev === null) {
            this.xPrev = x;
            this.dxPrev = 0;
            this.tPrev = timestampMs;
            return x;
        }

        const dt = Math.max((timestampMs - this.tPrev) / 1000, 1 / 120);
        this.tPrev = timestampMs;

        const dx = (x - this.xPrev) / dt;
        const aD = this._alpha(this.dCutoff, dt);
        const dxHat = aD * dx + (1 - aD) * this.dxPrev;
        this.dxPrev = dxHat;

        const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
        const aX = this._alpha(cutoff, dt);
        const xHat = aX * x + (1 - aX) * this.xPrev;
        this.xPrev = xHat;
        return xHat;
    }
}

class OneEuroFilter2D {
    constructor(minCutoff = 1.4, beta = 0.04) {
        this.fx = new OneEuroFilter1D(minCutoff, beta);
        this.fy = new OneEuroFilter1D(minCutoff, beta);
    }
    reset() {
        this.fx.reset();
        this.fy.reset();
    }
    filter(x, y, t) {
        return { x: this.fx.filter(x, t), y: this.fy.filter(y, t) };
    }
}

class GestureClassifier {
    constructor() {
        this.gestureNames = ['open_palm', 'point', 'thumb_up', 'thumb_down', 'fist'];
        this.gestureIcons = {
            open_palm: '✋',
            point: '☝️',
            thumb_up: '👍',
            thumb_down: '👎',
            fist: '✊',
            two_hands: '⚠️',
            none: '—'
        };
        this.gestureTR = {
            open_palm: 'Açık Avuç (Joystick)',
            point: 'İşaret Parmağı',
            thumb_up: 'Yakınlaş',
            thumb_down: 'Uzaklaş',
            fist: 'Yumruk (Durdur)',
            two_hands: 'Tek El Kullanın',
            none: 'Bekleniyor'
        };

        // Kararlı geçiş filtresi
        this.stableGesture = 'none';
        this.candidateGesture = 'none';
        this.candidateFrames = 0;

        // One-Euro filtreleri
        this.palmFilter = new OneEuroFilter2D(2.2, 0.08);
        this.pointerFilter = new OneEuroFilter2D(1.25, 0.08);

        // Sanal Joystick çapası (el açıldığında rahat tutulan noktaya sabitlenir)
        this.joyAnchor = null;      // { x, y } ham kamera koordinatında (0..1)
        this.joyDeadzone = 0.052;   // Durma bölgesi yarıçapı (kamera yüksekliği cinsinden)
        this.joyMaxRadius = 0.24;   // Tam hız yarıçapı
    }

    resetAnchors() {
        this.joyAnchor = null;
        this.palmFilter.reset();
        this.pointerFilter.reset();
    }

    process(payload) {
        const {
            handCount,
            timestampMs,
            landmarks,
            mpGestures,
            handedness,
            aspectRatio = 4 / 3
        } = payload;

        const emptyScores = { open_palm: 0, point: 0, thumb_up: 0, thumb_down: 0, fist: 0 };

        // 1. Çift el algılandı -> tek el uyarısı
        if (handCount >= 2) {
            this.stableGesture = 'two_hands';
            this.candidateGesture = 'two_hands';
            this.candidateFrames = 0;
            this.resetAnchors();
            return {
                gesture: 'two_hands',
                confidence: 1.0,
                multiHandWarning: true,
                handCount,
                handedness: null,
                allScores: emptyScores,
                joystick: null,
                pointerPos: null
            };
        }

        // 2. El yok -> sıfırla
        if (handCount === 0 || !landmarks) {
            this._updateStability('none', 2);
            this.resetAnchors();
            return {
                gesture: 'none',
                confidence: 0,
                multiHandWarning: false,
                handCount: 0,
                handedness: null,
                allScores: emptyScores,
                joystick: null,
                pointerPos: null
            };
        }

        // 3. Tek el (sağ veya sol): MediaPipe yerleşik sınıf + 2D en-boy oranlı geometri
        const metrics = this._compute2DMetrics(landmarks, aspectRatio);
        const topMp = mpGestures && mpGestures.length > 0 ? mpGestures[0] : null;
        const mpName = topMp ? topMp.categoryName : 'None';
        const mpScore = topMp ? topMp.score : 0;

        const { rawGesture, confidence, allScores } = this._decideGesture(mpName, mpScore, metrics);

        // Geçiş histerezisi: açık avuç veya işaret sırasında 1 karelik gürültüye kapılma
        const requiredFrames = (rawGesture === 'none' && this.stableGesture !== 'none') ? 3 : 2;
        const prevStable = this.stableGesture;
        const gesture = this._updateStability(rawGesture, requiredFrames);
        const gestureChanged = gesture !== prevStable;

        let joystick = null;
        let pointerPos = null;

        if (gesture === 'open_palm') {
            // Avuç merkezi (bilek + işaret/orta/serçe dibi ortalaması -> parmak hareketinden etkilenmez)
            const rawX = (landmarks[0].x + landmarks[5].x + landmarks[9].x + landmarks[17].x) / 4;
            const rawY = (landmarks[0].y + landmarks[5].y + landmarks[9].y + landmarks[17].y) / 4;

            if (gestureChanged || !this.joyAnchor) {
                this.palmFilter.reset();
                const p = this.palmFilter.filter(rawX, rawY, timestampMs);
                // Çapayı kameranın kenarlarına yapışmaması için [0.18..0.82] içine hafifçe sınırla
                this.joyAnchor = {
                    x: Math.max(0.18, Math.min(0.82, p.x)),
                    y: Math.max(0.18, Math.min(0.82, p.y))
                };
                joystick = {
                    anchorX: this.joyAnchor.x,
                    anchorY: this.joyAnchor.y,
                    curX: p.x,
                    curY: p.y,
                    normX: 0,
                    normY: 0,
                    deadzone: this.joyDeadzone,
                    maxRadius: this.joyMaxRadius,
                    active: false
                };
            } else {
                const p = this.palmFilter.filter(rawX, rawY, timestampMs);
                // Aynalı ekran ekseni: kullanıcı elini SAĞA götürünce rawX AZALIR -> dx POZİTİF olur!
                const dx = (this.joyAnchor.x - p.x) * aspectRatio;
                const dy = (p.y - this.joyAnchor.y);
                const dist = Math.hypot(dx, dy);

                let normX = 0;
                let normY = 0;
                let active = false;

                if (dist > this.joyDeadzone) {
                    active = true;
                    const t = Math.min(1, (dist - this.joyDeadzone) / (this.joyMaxRadius - this.joyDeadzone));
                    // Yumuşak üstel eğri: merkeze yakın ince ayar, kenarda hızlı 360° dönüş!
                    const curved = Math.pow(t, 1.45);
                    normX = (dx / dist) * curved;
                    normY = (dy / dist) * curved;
                }

                joystick = {
                    anchorX: this.joyAnchor.x,
                    anchorY: this.joyAnchor.y,
                    curX: p.x,
                    curY: p.y,
                    normX,
                    normY,
                    deadzone: this.joyDeadzone,
                    maxRadius: this.joyMaxRadius,
                    active
                };
            }
            this.pointerFilter.reset();
        } else if (gesture === 'point') {
            // İşaret parmağı ucu (landmark 8) -> aynalı ekran koordinatı + rahat erişim marjı
            const mirroredX = 1.0 - landmarks[8].x;
            const rawY = landmarks[8].y;
            const marginX = 0.11;
            const marginY = 0.10;
            const mappedX = Math.max(0, Math.min(1, (mirroredX - marginX) / (1 - 2 * marginX)));
            const mappedY = Math.max(0, Math.min(1, (rawY - marginY) / (1 - 2 * marginY)));

            if (gestureChanged) this.pointerFilter.reset();
            pointerPos = this.pointerFilter.filter(mappedX, mappedY, timestampMs);
            this.joyAnchor = null;
        } else {
            this.joyAnchor = null;
            this.pointerFilter.reset();
        }

        // MediaPipe aynasız görüntü etiketini kullanıcının gördüğü el yönüne çevir
        const handLabelTR = handedness === 'Left' ? 'Sağ El' : handedness === 'Right' ? 'Sol El' : null;

        return {
            gesture,
            confidence,
            multiHandWarning: false,
            handCount: 1,
            handedness: handLabelTR,
            allScores,
            joystick,
            pointerPos
        };
    }

    _updateStability(nextGesture, requiredFrames) {
        if (nextGesture === this.stableGesture) {
            this.candidateGesture = nextGesture;
            this.candidateFrames = 0;
            return this.stableGesture;
        }
        if (nextGesture === this.candidateGesture) {
            this.candidateFrames++;
            if (this.candidateFrames >= requiredFrames) {
                this.stableGesture = nextGesture;
                this.candidateFrames = 0;
            }
        } else {
            this.candidateGesture = nextGesture;
            this.candidateFrames = 1;
        }
        return this.stableGesture;
    }

    /**
     * Saf 2D en-boy oranlı (aspect-corrected) el metrikleri — Z derinlik sapması SIFIR!
     */
    _compute2DMetrics(lm, aspect) {
        const dist2 = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

        const palmLen = dist2(lm[0], lm[9]);
        const palmWidth = dist2(lm[5], lm[17]);
        const palmSize = Math.max(palmLen, palmWidth, 1e-4);

        const fingerState = (mcpIdx, pipIdx, tipIdx) => {
            const wrist = lm[0];
            const mcp = lm[mcpIdx];
            const pip = lm[pipIdx];
            const tip = lm[tipIdx];

            const tipDist = dist2(tip, wrist);
            const pipDist = dist2(pip, wrist);
            const ratio = tipDist / Math.max(pipDist, 1e-4);

            const v1x = (pip.x - mcp.x) * aspect, v1y = pip.y - mcp.y;
            const v2x = (tip.x - pip.x) * aspect, v2y = tip.y - pip.y;
            const m1 = Math.hypot(v1x, v1y) || 1;
            const m2 = Math.hypot(v2x, v2y) || 1;
            const cosAngle = (v1x * v2x + v1y * v2y) / (m1 * m2);

            return {
                extended: ratio > 1.12 && cosAngle > 0.45,
                curled: ratio < 1.08 || cosAngle < 0.15
            };
        };

        const index = fingerState(5, 6, 8);
        const middle = fingerState(9, 10, 12);
        const ring = fingerState(13, 14, 16);
        const pinky = fingerState(17, 18, 20);

        const thumbOutRatio = dist2(lm[4], lm[5]) / palmSize;
        const thumbDy = lm[4].y - lm[2].y; // Negatif = yukarı bakıyor, Pozitif = aşağı bakıyor

        const extendedCount = [index.extended, middle.extended, ring.extended, pinky.extended].filter(Boolean).length;
        const curledCount = [index.curled, middle.curled, ring.curled, pinky.curled].filter(Boolean).length;

        return {
            palmSize,
            index, middle, ring, pinky,
            extendedCount,
            curledCount,
            thumbOutRatio,
            thumbDy
        };
    }

    _decideGesture(mpName, mpScore, m) {
        const scores = { open_palm: 0, point: 0, thumb_up: 0, thumb_down: 0, fist: 0 };

        if (mpName === 'Open_Palm') scores.open_palm = mpScore;
        if (mpName === 'Pointing_Up') scores.point = mpScore;
        if (mpName === 'Thumb_Up') scores.thumb_up = mpScore;
        if (mpName === 'Thumb_Down') scores.thumb_down = mpScore;
        if (mpName === 'Closed_Fist') scores.fist = mpScore;

        // 1. 👍 BAŞPARMAK YUKARI -> YAKINLAŞ (Yerleşik %99 kararlı sınıf + 2D destek)
        const geomThumbUp = m.curledCount === 4 && m.thumbOutRatio > 0.48 && m.thumbDy < -0.04;
        if ((mpName === 'Thumb_Up' && mpScore >= 0.45) || geomThumbUp) {
            const conf = mpName === 'Thumb_Up' ? Math.max(mpScore, 0.85) : 0.85;
            scores.thumb_up = conf;
            return { rawGesture: 'thumb_up', confidence: conf, allScores: scores };
        }

        // 2. 👎 BAŞPARMAK AŞAĞI -> UZAKLAŞ
        const geomThumbDown = m.curledCount === 4 && m.thumbOutRatio > 0.48 && m.thumbDy > 0.04;
        if ((mpName === 'Thumb_Down' && mpScore >= 0.45) || geomThumbDown) {
            const conf = mpName === 'Thumb_Down' ? Math.max(mpScore, 0.85) : 0.85;
            scores.thumb_down = conf;
            return { rawGesture: 'thumb_down', confidence: conf, allScores: scores };
        }

        // 3. ☝️ İŞARET PARMAĞI -> ÜLKE SEÇİMİ (Yukarı veya yana işaret tam destekli)
        const mpPoint = mpName === 'Pointing_Up' && mpScore >= 0.45;
        const geomPoint = m.index.extended && !m.middle.extended && !m.ring.extended && !m.pinky.extended;
        if (mpPoint || geomPoint) {
            const conf = mpPoint ? Math.max(mpScore, 0.86) : 0.88;
            scores.point = conf;
            return { rawGesture: 'point', confidence: conf, allScores: scores };
        }

        // 4. ✊ YUMRUK -> DURDUR (Başparmak dışarıda değilken)
        const mpFist = mpName === 'Closed_Fist' && mpScore >= 0.50;
        const geomFist = m.curledCount === 4 && m.thumbOutRatio < 0.46;
        if (mpFist || geomFist) {
            const conf = mpFist ? Math.max(mpScore, 0.85) : 0.84;
            scores.fist = conf;
            return { rawGesture: 'fist', confidence: conf, allScores: scores };
        }

        // 5. ✋ AÇIK AVUÇ -> SANAL JOYSTICK (Aktifken el yana yatsa bile 3+ parmak açıkta kopmaz!)
        const mpPalm = mpName === 'Open_Palm' && mpScore >= (this.stableGesture === 'open_palm' ? 0.30 : 0.45);
        const geomPalm = this.stableGesture === 'open_palm' ? (m.extendedCount >= 3) : (m.extendedCount === 4);
        if (mpPalm || geomPalm) {
            const conf = mpPalm ? Math.max(mpScore, 0.86) : 0.85;
            scores.open_palm = conf;
            return { rawGesture: 'open_palm', confidence: conf, allScores: scores };
        }

        return { rawGesture: 'none', confidence: 0, allScores: scores };
    }
}

window.GestureClassifier = GestureClassifier;
