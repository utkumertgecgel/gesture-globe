/**
 * UIOverlay v2 — Uygulama Koordinatörü (60 FPS, Sıfır DOM Darboğazı)
 *
 * Bağlar:
 * - CountryIndex (Natural Earth 50m 241 ülke + Türkçe isimler)
 * - GlobeController (4K haritalı 3D dünya + sınırlar + raycasting)
 * - HandTracker (GPU MediaPipe GestureRecognizer, numHands: 2)
 * - GestureClassifier (One-Euro filtreli tek el kontrol + çift el uyarısı)
 */

class UIOverlay {
    constructor() {
        this.countryIndex = null;
        this.globe = null;
        this.tracker = null;
        this.classifier = null;

        // Sürekli zoom hızı (👍 yaklaş / 👎 uzaklaş)
        this.zoomSpeedPerSec = 1.65;

        // İşaret parmağı bekleme (dwell) ile ülke kilitleme
        this.dwellCountryKey = null;
        this.dwellStartTime = 0;
        this.dwellDurationMs = 850;
        this.dwellRingCircumference = 2 * Math.PI * 19; // ~119.38

        // Önbelleğe alınmış DOM referansları (her karede getElementById yok!)
        this.els = {};
        this._lastGesture = null;
        this._lastHandSide = null;
        this._lastPickCoords = null;
    }

    async init() {
        const statusEl = document.getElementById('loading-status');
        const progressBar = document.getElementById('progress-bar');

        try {
            // 1. Ülke haritası verisini yükle (241 ülke + 50m sınırlar)
            this.updateLoading(statusEl, progressBar, 'Dünya haritası ve ülke sınırları yükleniyor...', 25);
            this.countryIndex = new CountryIndex();
            await this.countryIndex.load('assets/countries-50m.json');

            // 2. Uygulama kabuğunu görünür yap ve 3D küreyi hemen başlat
            this.updateLoading(statusEl, progressBar, '4K 3D Dünya küresi oluşturuluyor...', 55);
            const appEl = document.getElementById('app');
            appEl.classList.remove('hidden');

            this._cacheElements();
            this._createConfidenceBars();
            this._setupButtons();

            this.globe = new GlobeController('globe-container', this.countryIndex);
            this.globe.onCountryHover = (country) => this._renderCountryHUD();
            this.globe.onCountrySelect = (country) => this._renderCountryHUD();

            // 3. Gesture Classifier + GPU MediaPipe GestureRecognizer
            this.classifier = new GestureClassifier();
            this.tracker = new HandTracker();
            this.tracker.onResults = (payload) => this.onHandResults(payload);

            this.updateLoading(statusEl, progressBar, 'MediaPipe GPU GestureRecognizer yükleniyor...', 78);
            try {
                await this.tracker.loadRecognizer((msg) => {
                    this.updateLoading(statusEl, progressBar, msg, 85);
                });
                if (this.els.delegateBadge) {
                    this.els.delegateBadge.textContent = this.tracker.delegate;
                }
            } catch (mpErr) {
                console.warn('MediaPipe yüklenemedi, fare kontrolü aktif:', mpErr);
                if (this.els.delegateBadge) this.els.delegateBadge.textContent = 'FARE';
            }

            // 4. Kamerayı başlat (kamera yoksa/reddedilirse küre fare ile sorunsuz çalışmaya devam eder)
            this.updateLoading(statusEl, progressBar, 'Kamera hazırlanıyor...', 92);
            if (this.tracker.isReady) {
                try {
                    const camInfo = await this.tracker.startCamera('camera-feed', 'hand-overlay');
                    this._populateCameraSelect(camInfo.cameras, camInfo.activeDeviceId);
                    this.els.cameraLed.classList.add('live');
                } catch (camErr) {
                    this._showCameraFallback('Kamera erişilemedi', 'İzin verin veya küreyi fare ile kontrol edin.');
                }
            } else {
                this._showCameraFallback('El takibi kapalı', 'Küreyi fare ile döndürüp ülkelere tıklayabilirsiniz.');
            }

            // 5. Yükleme ekranını kaldır
            this.updateLoading(statusEl, progressBar, 'Hazır!', 100);
            const loadingScreen = document.getElementById('loading-screen');
            loadingScreen.classList.add('fade-out');
            setTimeout(() => loadingScreen.remove(), 500);

            // Global erişim (debug / test kolaylığı)
            window.gestureGlobeApp = this;
        } catch (error) {
            console.error('Başlatma hatası:', error);
            statusEl.textContent = 'Hata: ' + error.message;
            statusEl.style.color = '#ef4444';
        }
    }

    _cacheElements() {
        this.els = {
            delegateBadge: document.getElementById('delegate-badge'),
            cameraLed: document.getElementById('camera-led'),
            cameraSelect: document.getElementById('camera-select'),
            cameraWrapper: document.getElementById('camera-wrapper'),
            handSideBadge: document.getElementById('hand-side-badge'),
            twoHandWarning: document.getElementById('two-hand-warning'),

            gestureIcon: document.getElementById('gesture-icon'),
            gestureName: document.getElementById('gesture-name'),
            gestureConf: document.getElementById('gesture-confidence'),
            confBarsContainer: document.getElementById('confidence-bars'),
            confBars: {},
            confVals: {},

            fingerCursor: document.getElementById('finger-cursor'),
            cursorDwellRing: document.getElementById('cursor-dwell-ring'),
            cursorTag: document.getElementById('cursor-country-tag'),
            cursorTagFlag: document.getElementById('cursor-tag-flag'),
            cursorTagName: document.getElementById('cursor-tag-name'),

            countryCard: document.getElementById('country-card'),
            countryFlag: document.getElementById('country-flag'),
            countryName: document.getElementById('country-name'),
            countryStateBadge: document.getElementById('country-state-badge'),
            countryMeta: document.getElementById('country-meta'),
            countryClearBtn: document.getElementById('country-clear-btn'),

            zoomIndicator: document.getElementById('zoom-indicator'),
            zoomIndFill: document.getElementById('zoom-ind-fill'),
            zoomIndValue: document.getElementById('zoom-ind-value'),

            guideItems: {}
        };

        document.querySelectorAll('.guide-item[data-guide]').forEach((el) => {
            this.els.guideItems[el.dataset.guide] = el;
        });
    }

    _createConfidenceBars() {
        const items = [
            { key: 'point', label: 'İşaret' },
            { key: 'open_palm', label: 'Açık Avuç' },
            { key: 'thumb_up', label: 'Yakınlaş 👍' },
            { key: 'thumb_down', label: 'Uzaklaş 👎' },
            { key: 'fist', label: 'Yumruk' }
        ];

        this.els.confBarsContainer.innerHTML = '';
        for (const item of items) {
            const row = document.createElement('div');
            row.className = 'confidence-bar-item';
            row.innerHTML = `
                <span class="confidence-bar-label">${item.label}</span>
                <div class="confidence-bar-track">
                    <div class="confidence-bar-fill" id="conf-bar-${item.key}"></div>
                </div>
                <span class="confidence-bar-value" id="conf-val-${item.key}">0%</span>
            `;
            this.els.confBarsContainer.appendChild(row);
            this.els.confBars[item.key] = row.querySelector(`#conf-bar-${item.key}`);
            this.els.confVals[item.key] = row.querySelector(`#conf-val-${item.key}`);
        }
    }

    _setupButtons() {
        // Harita stili değiştirme (Uydu / Siyasi / Gece)
        const styleBtns = document.querySelectorAll('.style-btn');
        styleBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                styleBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                if (this.globe) this.globe.setMapStyle(btn.dataset.style);
            });
        });

        // Sıfırla butonu
        const resetBtn = document.getElementById('btn-reset');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                if (this.globe) this.globe.reset();
            });
        }

        // Seçili ülke temizle
        if (this.els.countryClearBtn) {
            this.els.countryClearBtn.addEventListener('click', () => {
                if (this.globe) this.globe.clearSelection();
            });
        }

        // Rehber panel aç/kapa
        const toggleBtn = document.getElementById('guide-toggle');
        const guideContent = document.getElementById('guide-content');
        if (toggleBtn && guideContent) {
            toggleBtn.addEventListener('click', () => {
                const hidden = guideContent.style.display === 'none';
                guideContent.style.display = hidden ? 'block' : 'none';
                toggleBtn.textContent = hidden ? '▼' : '▲';
            });
        }

        // Kamera seçici
        if (this.els.cameraSelect) {
            this.els.cameraSelect.addEventListener('change', async (e) => {
                try {
                    await this.tracker.switchCamera(e.target.value);
                } catch (err) {
                    console.warn('Kamera değiştirilemedi:', err);
                }
            });
        }
    }

    _populateCameraSelect(cameras, activeId) {
        if (!cameras || cameras.length <= 1 || !this.els.cameraSelect) return;
        this.els.cameraSelect.innerHTML = '';
        cameras.forEach((cam, idx) => {
            const opt = document.createElement('option');
            opt.value = cam.deviceId;
            opt.textContent = cam.label || `Kamera ${idx + 1}`;
            if (cam.deviceId === activeId) opt.selected = true;
            this.els.cameraSelect.appendChild(opt);
        });
        this.els.cameraSelect.classList.remove('hidden');
    }

    _showCameraFallback(title, subtitle) {
        if (!this.els.cameraWrapper) return;
        this.els.cameraLed.classList.remove('live');
        const div = document.createElement('div');
        div.className = 'camera-fallback';
        div.innerHTML = `<span>📷</span><strong>${title}</strong><small>${subtitle}</small>`;
        this.els.cameraWrapper.appendChild(div);
    }

    // ================================================================
    // EL TAKİBİ SONUÇLARI -> KÜRE & ÜLKE KONTROLÜ
    // ================================================================

    onHandResults(payload) {
        const result = this.classifier.process(payload);
        this._updateGestureHUD(result);
        this._applyGlobeControl(result, payload.timestampMs);
        return result;
    }

    _updateGestureHUD(result) {
        // Çift el uyarısı
        if (result.multiHandWarning) {
            this.els.twoHandWarning.classList.remove('hidden');
            this.els.cameraLed.classList.remove('live');
            this.els.cameraLed.classList.add('warn');
        } else {
            this.els.twoHandWarning.classList.add('hidden');
            this.els.cameraLed.classList.remove('warn');
            if (this.tracker.cameraAvailable) this.els.cameraLed.classList.add('live');
        }

        // Sağ / Sol el etiketi (yalnızca değiştiğinde DOM yaz)
        if (result.handedness !== this._lastHandSide) {
            this._lastHandSide = result.handedness;
            if (result.handedness) {
                this.els.handSideBadge.textContent = result.handedness;
                this.els.handSideBadge.classList.remove('hidden');
            } else {
                this.els.handSideBadge.classList.add('hidden');
            }
        }

        // Aktif hareket metni & rehber vurgusu
        if (result.gesture !== this._lastGesture) {
            this._lastGesture = result.gesture;
            this.els.gestureIcon.textContent = this.classifier.gestureIcons[result.gesture] || '—';
            this.els.gestureName.textContent = this.classifier.gestureTR[result.gesture] || result.gesture;

            Object.entries(this.els.guideItems).forEach(([key, el]) => {
                el.classList.toggle('active', key === result.gesture);
            });
        }

        if (result.gesture === 'two_hands') {
            this.els.gestureConf.textContent = 'Lütfen tek el gösterin';
        } else if (result.gesture === 'none') {
            this.els.gestureConf.textContent = result.handCount === 0 ? 'Kameraya elini göster' : 'Nötr el pozisyonu';
        } else {
            this.els.gestureConf.textContent = `Güven: ${(result.confidence * 100).toFixed(0)}%`;
        }

        // Güven çubukları
        for (const [key, val] of Object.entries(result.allScores)) {
            const pct = Math.round(val * 100);
            if (this.els.confBars[key]) this.els.confBars[key].style.width = `${pct}%`;
            if (this.els.confVals[key]) this.els.confVals[key].textContent = `${pct}%`;
        }
    }

    _applyGlobeControl(result, nowMs) {
        if (!this.globe) return;

        // Çift el varsa tüm hareketleri anında durdur ve imleçleri gizle
        if (result.multiHandWarning) {
            this.globe.brake();
            this._hideFingerCursor();
            this.els.zoomIndicator.classList.add('hidden');
            return;
        }

        const isZooming = result.gesture === 'thumb_up' || result.gesture === 'thumb_down';

        // İmleç ve zoom göstergesini hareket değişince temizle
        if (result.gesture !== 'point') {
            this._hideFingerCursor();
        }
        if (!isZooming) {
            this.globe.setZoomVelocity(0);
            this.els.zoomIndicator.classList.add('hidden');
        }
        if (result.gesture !== 'open_palm') {
            this.globe.clearJoystickInput();
        }

        switch (result.gesture) {
            case 'open_palm':
                this.globe.releaseBrake();
                if (result.joystick) {
                    this.globe.setJoystickInput(result.joystick.normX, result.joystick.normY);
                }
                break;

            case 'thumb_up':
                this.globe.releaseBrake();
                this.globe.setZoomVelocity(-this.zoomSpeedPerSec);
                this._updateZoomIndicator('👍 Yakınlaşılıyor');
                break;

            case 'thumb_down':
                this.globe.releaseBrake();
                this.globe.setZoomVelocity(+this.zoomSpeedPerSec);
                this._updateZoomIndicator('👎 Uzaklaşılıyor');
                break;

            case 'point':
                this.globe.brake(); // İşaret ederken küre sabit dursun -> küçük ülkeleri tutturmak çok kolay!
                if (result.pointerPos) {
                    this._handleFingerPointing(result.pointerPos, nowMs);
                }
                break;

            case 'fist':
                this.globe.brake();
                break;

            case 'none':
                this.globe.releaseBrake();
                break;
        }
    }

    _handleFingerPointing(pointerPos, nowMs) {
        const px = pointerPos.x * window.innerWidth;
        const py = pointerPos.y * window.innerHeight;

        // GPU hızlandırmalı imleç konumu (sıfır reflow)
        this.els.fingerCursor.classList.remove('hidden');
        this.els.fingerCursor.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;

        // 3D küre üzerinde raycast + kesin ülke tespiti
        const pick = this.globe.pickAtScreen(pointerPos.x, pointerPos.y, true);
        if (pick.hit) {
            this._lastPickCoords = { lat: pick.lat, lon: pick.lon };
        }

        if (pick.hit && pick.country) {
            const c = pick.country;
            this.els.cursorTagFlag.textContent = c.flag;
            this.els.cursorTagName.textContent = c.nameTR;
            this.els.cursorTag.classList.remove('hidden');

            // Aynı ülkenin üzerinde ~0.85 sn sabit durulursa otomatik seç/sabitle!
            if (this.dwellCountryKey !== c.key) {
                this.dwellCountryKey = c.key;
                this.dwellStartTime = nowMs;
            }
            const elapsed = nowMs - this.dwellStartTime;
            const progress = Math.min(1, elapsed / this.dwellDurationMs);
            const offset = this.dwellRingCircumference * (1 - progress);
            this.els.cursorDwellRing.style.strokeDashoffset = offset.toFixed(2);

            if (progress >= 1 && (!this.globe.selectedCountry || this.globe.selectedCountry.key !== c.key)) {
                this.globe.selectCountry(c);
            }
        } else {
            this.els.cursorTag.classList.add('hidden');
            this.dwellCountryKey = null;
            this.els.cursorDwellRing.style.strokeDashoffset = this.dwellRingCircumference.toFixed(2);
        }

        this._renderCountryHUD();
    }

    _hideFingerCursor() {
        this.els.fingerCursor.classList.add('hidden');
        this.els.cursorTag.classList.add('hidden');
        this.dwellCountryKey = null;
        this.els.cursorDwellRing.style.strokeDashoffset = this.dwellRingCircumference.toFixed(2);
        if (this.globe) this.globe.hideReticle();
    }

    _updateZoomIndicator(prefix = 'Yakınlaştırma') {
        const g = this.globe;
        const norm = 1 - (g.currentZoom - g.minZoom) / (g.maxZoom - g.minZoom); // 0=uzak, 1=yakın
        const pct = Math.max(0, Math.min(100, norm * 100));
        const zoomMult = (g.maxZoom / g.currentZoom).toFixed(1);

        this.els.zoomIndicator.classList.remove('hidden');
        this.els.zoomIndFill.style.width = `${pct.toFixed(0)}%`;
        this.els.zoomIndValue.textContent = `${prefix} · ${zoomMult}×`;
    }

    _renderCountryHUD() {
        if (!this.globe) return;
        const hovered = this.globe.hoveredCountry;
        const selected = this.globe.selectedCountry;
        const active = hovered || selected;

        if (!active) {
            this.els.countryCard.classList.add('hidden');
            return;
        }

        const isSelectedShown = !hovered || (selected && hovered.key === selected.key);
        this.els.countryCard.classList.remove('hidden');
        this.els.countryCard.classList.toggle('selected', Boolean(isSelectedShown && selected));

        this.els.countryFlag.textContent = active.flag;
        this.els.countryName.textContent = active.nameTR;
        this.els.countryStateBadge.textContent = (isSelectedShown && selected) ? 'Seçili Ülke' : 'Önizleme';

        // Meta satırı: İngilizce isim (farklıysa) + ISO kodu + enlem/boylam
        const parts = [];
        if (active.nameEN && active.nameEN.toLowerCase() !== active.nameTR.toLowerCase()) {
            parts.push(active.nameEN);
        }
        if (active.iso2) parts.push(active.iso2);

        const lat = active.centroid ? active.centroid[1] : (this._lastPickCoords ? this._lastPickCoords.lat : null);
        const lon = active.centroid ? active.centroid[0] : (this._lastPickCoords ? this._lastPickCoords.lon : null);
        if (lat !== null && lon !== null) {
            const latStr = `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'K' : 'G'}`;
            const lonStr = `${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'D' : 'B'}`;
            parts.push(`${latStr}, ${lonStr}`);
        }
        this.els.countryMeta.textContent = parts.join(' · ');

        // Yalnızca sabit seçili ülke varsa temizleme düğmesini göster
        this.els.countryClearBtn.classList.toggle('hidden', !selected);
    }

    updateLoading(statusEl, progressBar, message, percent) {
        if (statusEl) statusEl.textContent = message;
        if (progressBar) progressBar.style.width = `${percent}%`;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const app = new UIOverlay();
    await app.init();
});
