/**
 * HandTracker v2 — GPU Hızlandırmalı @mediapipe/tasks-vision GestureRecognizer
 *
 * - Google'ın hazır GestureRecognizer modeli (Open_Palm, Closed_Fist, Pointing_Up, vb.)
 * - WebGL GPU delegate (CPU fallback destekli)
 * - 3D render döngüsünden ayrılmış (decoupled ~30Hz) video işleme -> 60 FPS akıcılık
 * - numHands: 2 -> Tek el (sağ/sol) tam destek + çift el algılandığında uyarı
 * - Canvas boyutu yalnızca değiştiğinde güncellenir (her karede GPU buffer sıfırlanmaz)
 */

const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [0, 9], [9, 10], [10, 11], [11, 12],
    [0, 13], [13, 14], [14, 15], [15, 16],
    [0, 17], [17, 18], [18, 19], [19, 20],
    [5, 9], [9, 13], [13, 17]
];

const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20]);

class HandTracker {
    constructor() {
        this.gestureRecognizer = null;
        this.videoElement = null;
        this.canvasElement = null;
        this.canvasCtx = null;

        this.stream = null;
        this.cameras = [];
        this.activeDeviceId = null;

        this.isRunning = false;
        this.isReady = false;
        this.delegate = 'GPU';
        this.cameraAvailable = false;

        this.lastVideoTime = -1;
        this.lastProcessTime = 0;
        this.minFrameIntervalMs = 30; // ~33 Hz AI işleme -> 3D sahneye tam 60 FPS alan bırakır

        this.onResults = null;
        this.currentVisualState = { gesture: 'none', multiHand: false };
    }

    /**
     * MediaPipe Tasks Vision GestureRecognizer'ı yerelden yükler (GPU öncelikli)
     */
    async loadRecognizer(onProgress = null) {
        if (onProgress) onProgress('MediaPipe Tasks Vision yükleniyor...');

        const bundleUrl = new URL('vendor/mediapipe/vision_bundle.mjs', window.location.href).href;
        const wasmUrl = new URL('vendor/mediapipe/wasm', window.location.href).href;
        const modelUrl = new URL('vendor/mediapipe/gesture_recognizer.task', window.location.href).href;

        const visionPkg = await import(bundleUrl);
        const { FilesetResolver, GestureRecognizer } = visionPkg;

        if (onProgress) onProgress('WASM & GPU çalışma zamanı hazırlanıyor...');
        const vision = await FilesetResolver.forVisionTasks(wasmUrl);

        if (onProgress) onProgress('Hazır GestureRecognizer modeli başlatılıyor...');

        const createWithDelegate = async (delegate) => {
            return await GestureRecognizer.createFromOptions(vision, {
                baseOptions: {
                    modelAssetPath: modelUrl,
                    delegate
                },
                runningMode: 'VIDEO',
                numHands: 2,
                minHandDetectionConfidence: 0.55,
                minHandPresenceConfidence: 0.55,
                minTrackingConfidence: 0.50
            });
        };

        try {
            this.gestureRecognizer = await createWithDelegate('GPU');
            this.delegate = 'GPU';
            console.log('✅ MediaPipe GestureRecognizer (GPU) hazır.');
        } catch (gpuErr) {
            console.warn('⚠️ GPU delegate başlatılamadı, CPU moduna geçiliyor:', gpuErr.message);
            this.gestureRecognizer = await createWithDelegate('CPU');
            this.delegate = 'CPU';
            console.log('✅ MediaPipe GestureRecognizer (CPU) hazır.');
        }

        this.isReady = true;
    }

    /**
     * Kamera listesini alır, gerçek PC kamerasını tercih eder ve video akışını başlatır.
     */
    async startCamera(videoElementId, canvasElementId, requestedDeviceId = null) {
        this.videoElement = document.getElementById(videoElementId);
        this.canvasElement = document.getElementById(canvasElementId);
        this.canvasCtx = this.canvasElement.getContext('2d');

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.cameraAvailable = false;
            throw new Error('Tarayıcı kamera API desteğine sahip değil.');
        }

        // Önceki stream varsa kapat
        this.stopStream();

        try {
            let preferredId = requestedDeviceId;

            if (!preferredId) {
                // İzin al ve cihaz etiketlerini oku
                const tempStream = await navigator.mediaDevices.getUserMedia({ video: true });
                tempStream.getTracks().forEach(t => t.stop());

                const devices = await navigator.mediaDevices.enumerateDevices();
                this.cameras = devices.filter(d => d.kind === 'videoinput');
                preferredId = this._pickBestCamera(this.cameras);
            } else {
                const devices = await navigator.mediaDevices.enumerateDevices();
                this.cameras = devices.filter(d => d.kind === 'videoinput');
            }

            const videoConstraints = {
                width: { ideal: 480 },
                height: { ideal: 360 },
                frameRate: { ideal: 30, max: 30 }
            };
            if (preferredId) {
                videoConstraints.deviceId = { exact: preferredId };
            }

            this.stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
            this.activeDeviceId = preferredId;
            this.videoElement.srcObject = this.stream;
            await this.videoElement.play();

            // Canvas boyutunu YALNIZCA burada bir kez eşitle (her karede yeniden tahsis yapma!)
            this._syncCanvasSize();

            this.cameraAvailable = true;
            if (!this.isRunning) {
                this.isRunning = true;
                this._loop();
            }

            return {
                cameras: this.cameras,
                activeDeviceId: this.activeDeviceId
            };
        } catch (err) {
            this.cameraAvailable = false;
            console.warn('Kamera başlatılamadı:', err);
            throw err;
        }
    }

    async switchCamera(deviceId) {
        if (!deviceId || deviceId === this.activeDeviceId) return;
        return await this.startCamera('camera-feed', 'hand-overlay', deviceId);
    }

    stopStream() {
        if (this.stream) {
            this.stream.getTracks().forEach(t => t.stop());
            this.stream = null;
        }
    }

    _pickBestCamera(cameras) {
        if (!cameras.length) return null;

        const skipKeywords = [
            'virtual', 'droid', 'phone', 'obs', 'snap',
            'ivcam', 'epoc', 'manycam', 'iriun', 'camo', 'galaxy', 'iphone'
        ];
        const hwKeywords = [
            'usb', 'integrated', 'chicony', 'webcam', 'hd camera',
            'realtek', 'bison', 'logitech', 'hp wide', 'lenovo', 'facetime'
        ];

        for (const cam of cameras) {
            const label = (cam.label || '').toLowerCase();
            const isVirtual = skipKeywords.some(kw => label.includes(kw));
            const isHw = hwKeywords.some(kw => label.includes(kw));
            if (!isVirtual && isHw && cam.deviceId) return cam.deviceId;
        }
        for (const cam of cameras) {
            const label = (cam.label || '').toLowerCase();
            if (!skipKeywords.some(kw => label.includes(kw)) && cam.deviceId) {
                return cam.deviceId;
            }
        }
        return cameras[0].deviceId || null;
    }

    _syncCanvasSize() {
        if (!this.videoElement || !this.canvasElement) return;
        const vw = this.videoElement.videoWidth || 480;
        const vh = this.videoElement.videoHeight || 360;
        if (this.canvasElement.width !== vw || this.canvasElement.height !== vh) {
            this.canvasElement.width = vw;
            this.canvasElement.height = vh;
        }
    }

    _loop() {
        if (!this.isRunning) return;
        requestAnimationFrame(() => this._loop());

        if (!this.isReady || !this.cameraAvailable || !this.videoElement) return;
        if (this.videoElement.readyState < 2) return;

        const now = performance.now();
        if (now - this.lastProcessTime < this.minFrameIntervalMs) return;

        const vTime = this.videoElement.currentTime;
        if (vTime === this.lastVideoTime) return;

        this.lastVideoTime = vTime;
        this.lastProcessTime = now;

        this._syncCanvasSize();

        try {
            const result = this.gestureRecognizer.recognizeForVideo(this.videoElement, now);
            this._handleRecognitionResult(result, now);
        } catch (err) {
            // Geçici frame hatası -> döngüyü kırma
        }
    }

    _handleRecognitionResult(result, timestampMs) {
        const ctx = this.canvasCtx;
        const w = this.canvasElement.width;
        const h = this.canvasElement.height;
        ctx.clearRect(0, 0, w, h);

        const allLandmarks = result.landmarks || [];
        const allWorld = result.worldLandmarks || [];
        const allGestures = result.gestures || [];
        const allHandedness = result.handedness || [];
        const handCount = allLandmarks.length;

        const payload = {
            handCount,
            timestampMs,
            aspectRatio: w / (h || 1),
            landmarks: handCount === 1 ? allLandmarks[0] : null,
            worldLandmarks: handCount === 1 ? (allWorld[0] || null) : null,
            mpGestures: handCount === 1 ? (allGestures[0] || []) : [],
            handedness: handCount === 1 ? (allHandedness[0] && allHandedness[0][0] ? allHandedness[0][0].categoryName : null) : null
        };

        // Önce sınıflandırıcıya gönder ki iskelet rengini aktif harekete göre boyayabilelim
        let classified = null;
        if (this.onResults) {
            classified = this.onResults(payload);
        }

        if (handCount === 1) {
            const gesture = classified ? classified.gesture : 'none';
            this._drawHandSkeleton(ctx, allLandmarks[0], w, h, gesture, false);
            if (gesture === 'open_palm' && classified && classified.joystick) {
                this._drawJoystickOverlay(ctx, classified.joystick, w, h);
            }
        } else if (handCount >= 2) {
            // Çift el algılandı: her iki eli kırmızı/uyarı tonunda çiz
            for (let i = 0; i < handCount; i++) {
                this._drawHandSkeleton(ctx, allLandmarks[i], w, h, 'two_hands', true);
            }
        }
    }

    _drawJoystickOverlay(ctx, joy, w, h) {
        const ax = joy.anchorX * w;
        const ay = joy.anchorY * h;
        const cx = joy.curX * w;
        const cy = joy.curY * h;
        const dzPx = joy.deadzone * h;
        const maxPx = joy.maxRadius * h;

        // Dış maksimum hız çemberi
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(ax, ay, maxPx, 0, Math.PI * 2);
        ctx.stroke();

        // Merkez durma (deadzone) halkası
        ctx.setLineDash([]);
        ctx.strokeStyle = joy.active ? 'rgba(56, 189, 248, 0.75)' : 'rgba(148, 163, 184, 0.65)';
        ctx.fillStyle = joy.active ? 'rgba(56, 189, 248, 0.08)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ax, ay, dzPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Merkez noktası
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ax, ay, 3, 0, Math.PI * 2);
        ctx.fill();

        // Aktif yön vektörü
        if (joy.active) {
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(cx, cy);
            ctx.stroke();

            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(cx, cy, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }
        ctx.restore();
    }

    _drawHandSkeleton(ctx, lm, w, h, gesture, isWarning) {
        const lineColor = isWarning
            ? 'rgba(239, 68, 68, 0.8)'
            : gesture === 'point'
                ? 'rgba(56, 189, 248, 0.85)'
                : gesture === 'thumb_up'
                    ? 'rgba(34, 197, 94, 0.88)'
                    : gesture === 'thumb_down'
                        ? 'rgba(251, 191, 36, 0.88)'
                        : gesture === 'fist'
                            ? 'rgba(244, 63, 94, 0.78)'
                            : 'rgba(129, 140, 248, 0.72)';

        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let i = 0; i < HAND_CONNECTIONS.length; i++) {
            const [a, b] = HAND_CONNECTIONS[i];
            ctx.moveTo(lm[a].x * w, lm[a].y * h);
            ctx.lineTo(lm[b].x * w, lm[b].y * h);
        }
        ctx.stroke();

        // Noktalar
        for (let i = 0; i < lm.length; i++) {
            const x = lm[i].x * w;
            const y = lm[i].y * h;
            const isIndexTip = i === 8;
            const isThumbTip = i === 4;
            const isTip = FINGERTIP_INDICES.has(i);

            let r = isTip ? 4.2 : 2.6;
            let fill = isWarning ? '#ef4444' : '#818cf8';

            if (!isWarning) {
                if (gesture === 'point' && isIndexTip) {
                    r = 6.5;
                    fill = '#38bdf8';
                } else if (gesture === 'thumb_up' && isThumbTip) {
                    r = 6.5;
                    fill = '#22c55e';
                } else if (gesture === 'thumb_down' && isThumbTip) {
                    r = 6.5;
                    fill = '#fbbf24';
                } else if (isTip) {
                    fill = '#f43f5e';
                } else if (i === 0) {
                    r = 4.2;
                    fill = '#6366f1';
                }
            }

            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = fill;
            ctx.fill();
            if (isTip || i === 0) {
                ctx.strokeStyle = 'rgba(255,255,255,0.85)';
                ctx.lineWidth = 1.2;
                ctx.stroke();
            }
        }

    }
}

window.HandTracker = HandTracker;
