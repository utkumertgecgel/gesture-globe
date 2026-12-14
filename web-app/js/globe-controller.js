/**
 * GlobeController v2 — Yüksek Detaylı Haritalı 3D Dünya Küresi ve Ülke Seçimi
 *
 * Özellikler:
 * - 4K NASA Blue Marble uydu haritası + 2K Topografi Kabartma + Okyanus Specular + 4K Gece Işıkları
 * - Natural Earth 50m (241 ülke/bölge) tek draw-call 3D ülke sınır çizgileri
 * - Gerçek zamanlı hover / seçili ülke dolgusu + parlayan 3D sınır vurgusu
 * - İşaret parmağı / fare raycasting ile (enlem, boylam) -> kesin ülke tespiti
 * - Delta-time (dt) tabanlı 60 FPS akıcı animasyon, zoom'a duyarlı hassasiyet ve atalet
 */

class GlobeController {
    constructor(containerId, countryIndex) {
        this.container = document.getElementById(containerId);
        this.countryIndex = countryIndex;

        this.scene = null;
        this.camera = null;
        this.renderer = null;

        // Tüm küre katmanları aynı grupta — 100% senkron dönüş
        this.globeGroup = null;
        this.globeMesh = null;
        this.highlightMesh = null;
        this.highlightCanvas = null;
        this.highlightCtx = null;
        this.highlightTexture = null;
        this.bordersLines = null;
        this.activeBorderGroup = null;
        this.hoverBorderLines = null;
        this.selectedBorderLines = null;
        this.surfaceReticle = null;
        this.atmosphere = null;
        this.stars = null;

        // Harita temaları ve dokular
        this.textures = {};
        this.mapStyle = 'satellite'; // 'satellite' | 'political' | 'night'
        this.politicalTexture = null;

        // Başlangıç: Türkiye & Avrupa merkeze baksın (lat ~34°, lon ~30°)
        const initLat = 34;
        const initLon = 30;
        this.defaultRotX = (initLat * Math.PI) / 180;
        this.defaultRotY = -((90 + initLon) * Math.PI) / 180;

        this.targetRotationX = this.defaultRotX;
        this.targetRotationY = this.defaultRotY;
        this.currentRotationX = this.defaultRotX;
        this.currentRotationY = this.defaultRotY;

        // Atalet hızı (fare sürükleme sonrası) + Sürekli Joystick / Zoom hızları (60 FPS akıcı)
        this.velocityX = 0;
        this.velocityY = 0;
        this.joyVelX = 0;   // rad/sn (yukarı/aşağı eğim)
        this.joyVelY = 0;   // rad/sn (sağa/sola dönüş)
        this.zoomVel = 0;   // birim/sn (👍 yaklaş / 👎 uzaklaş)

        this.minZoom = 1.32;
        this.maxZoom = 4.6;
        this.defaultZoom = 2.75;
        this.targetZoom = this.defaultZoom;
        this.currentZoom = this.defaultZoom;

        // Otomatik dönüş yalnızca etkileşim yokken nazikçe devam eder
        this.autoRotate = true;
        this.autoRotateEnabled = true;
        this.autoRotateSpeed = 0.045; // rad/sn
        this.lastInteractionTime = 0;
        this.autoRotateDelayMs = 6000;
        this.isBraking = false;

        // Ülke seçim durumu
        this.hoveredCountry = null;
        this.selectedCountry = null;
        this._lastDrawnHoverKey = null;
        this._lastDrawnSelectedKey = null;

        // Raycaster (yeniden tahsis yok, GC dostu)
        this.raycaster = new THREE.Raycaster();
        this._ndc = new THREE.Vector2();
        this._localPt = new THREE.Vector3();
        this._normalVec = new THREE.Vector3();
        this._zAxis = new THREE.Vector3(0, 0, 1);

        // Callback'ler
        this.onCountryHover = null;
        this.onCountrySelect = null;

        // Fare etkileşim durumu
        this.isMouseDragging = false;
        this.mouseDownPos = { x: 0, y: 0 };
        this.lastMousePos = { x: 0, y: 0 };
        this.mouseMovedDist = 0;

        // FPS & Zamanlama
        this.frameCount = 0;
        this.lastFpsTime = performance.now();
        this.lastFrameTime = performance.now();
        this.fps = 60;
        this.fpsEl = document.getElementById('fps-value');

        this.init();
    }

    init() {
        this.createScene();
        this.addLighting();
        this.createStars();
        this.createGlobe();
        this.createCountryBorders();
        this.createHighlightLayer();
        this.createSurfaceReticle();
        this.createAtmosphere();
        this.setupMouseControls();

        window.addEventListener('resize', () => this.onResize());
        this.animate();
    }

    createScene() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x030712);

        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;

        this.camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 500);
        this.camera.position.set(0, 0, this.currentZoom);

        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: false,
            powerPreference: 'high-performance'
        });
        this.renderer.setSize(w, h);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.outputEncoding = THREE.sRGBEncoding;
        this.container.appendChild(this.renderer.domElement);

        this.globeGroup = new THREE.Group();
        this.globeGroup.rotation.order = 'XYZ';
        this.globeGroup.rotation.x = this.currentRotationX;
        this.globeGroup.rotation.y = this.currentRotationY;
        this.scene.add(this.globeGroup);
    }

    addLighting() {
        // Güneş ışığı (kameraya göre önden-sağ üstten hafif açı — tüm görünen yüz aydınlık ve 3D derinlikli)
        const sunLight = new THREE.DirectionalLight(0xfffaf0, 1.35);
        sunLight.position.set(4, 2.5, 5.5);
        this.scene.add(sunLight);

        // Yumuşak dolgu ışığı (karanlık kenarlarda bile harita okunaklı kalsın)
        const fillLight = new THREE.DirectionalLight(0x88b4ff, 0.42);
        fillLight.position.set(-5, -1.5, 3);
        this.scene.add(fillLight);

        // Ortam ışığı
        const ambientLight = new THREE.AmbientLight(0x64748b, 0.55);
        this.scene.add(ambientLight);
    }

    createGlobe() {
        const geometry = new THREE.SphereGeometry(1, 96, 64);
        const loader = new THREE.TextureLoader();
        const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

        const loadTex = (url, isColor = true) => {
            const tex = loader.load(url);
            tex.anisotropy = maxAniso;
            if (isColor) tex.encoding = THREE.sRGBEncoding;
            return tex;
        };

        this.textures.satellite = loadTex('assets/earth-blue-marble.jpg', true);
        this.textures.night = loadTex('assets/earth-night.jpg', true);
        this.textures.bump = loadTex('assets/earth-topology.png', false);
        this.textures.specular = loadTex('assets/earth-water.png', false);

        const material = new THREE.MeshPhongMaterial({
            map: this.textures.satellite,
            bumpMap: this.textures.bump,
            bumpScale: 0.022,
            specularMap: this.textures.specular,
            specular: new THREE.Color(0x3b5998),
            shininess: 22
        });

        this.globeMesh = new THREE.Mesh(geometry, material);
        this.globeGroup.add(this.globeMesh);
    }

    /**
     * Siyasi harita dokusu (241 ülkeyi farklı tonlarda yüksek netlikte çizer — talep edildiğinde bir kez üretilir)
     */
    _getPoliticalTexture() {
        if (this.politicalTexture) return this.politicalTexture;

        const w = 4096, h = 2048;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');

        // Derin harita okyanusu
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#0b1e38');
        grad.addColorStop(0.5, '#0f294a');
        grad.addColorStop(1, '#0b1e38');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Zarif siyasi harita renk paleti (birbirinden kolay ayrılan ama göz yormayan modern atlas tonları)
        const palette = [
            '#2e6f6e', '#3d5a80', '#4f772d', '#7f5539', '#5e548e',
            '#2a6f97', '#6b705c', '#8d5b4c', '#3a7ca5', '#52796f',
            '#6c584c', '#457b9d'
        ];

        if (this.countryIndex && this.countryIndex.isLoaded) {
            this.countryIndex.countries.forEach((c, idx) => {
                ctx.fillStyle = c.iso2 === 'AQ' ? '#cbd5e1' : palette[idx % palette.length];
                this._drawCountryPolygonsOnCanvas(ctx, c, w, h, true, false);
            });
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        this.politicalTexture = tex;
        return tex;
    }

    setMapStyle(style) {
        if (!this.globeMesh || !['satellite', 'political', 'night'].includes(style)) return;
        this.mapStyle = style;
        const mat = this.globeMesh.material;

        if (style === 'satellite') {
            mat.map = this.textures.satellite;
            mat.bumpMap = this.textures.bump;
            mat.bumpScale = 0.022;
            mat.specularMap = this.textures.specular;
            mat.specular.set(0x3b5998);
            mat.shininess = 22;
            mat.emissive.set(0x000000);
            if (this.bordersLines) {
                this.bordersLines.material.color.set(0xe2e8f0);
                this.bordersLines.material.opacity = 0.34;
            }
        } else if (style === 'political') {
            mat.map = this._getPoliticalTexture();
            mat.bumpMap = null;
            mat.specularMap = this.textures.specular;
            mat.specular.set(0x1e3a5f);
            mat.shininess = 10;
            mat.emissive.set(0x050a14);
            if (this.bordersLines) {
                this.bordersLines.material.color.set(0xf8fafc);
                this.bordersLines.material.opacity = 0.55;
            }
        } else if (style === 'night') {
            mat.map = this.textures.night;
            mat.bumpMap = this.textures.bump;
            mat.bumpScale = 0.015;
            mat.specularMap = this.textures.specular;
            mat.specular.set(0x1d4ed8);
            mat.shininess = 15;
            mat.emissive.set(0x141824);
            if (this.bordersLines) {
                this.bordersLines.material.color.set(0x38bdf8);
                this.bordersLines.material.opacity = 0.42;
            }
        }
        mat.needsUpdate = true;
    }

    /**
     * Natural Earth 50m tüm ülke sınırlarını tek bir BufferGeometry LineSegments olarak çizer (1 draw call!)
     */
    createCountryBorders() {
        if (!this.countryIndex || !this.countryIndex.borderMesh) return;

        const positions = [];
        const radius = 1.0022;
        const mesh = this.countryIndex.borderMesh;
        const lines = mesh.type === 'MultiLineString' ? mesh.coordinates : [mesh.coordinates];

        for (let l = 0; l < lines.length; l++) {
            const line = lines[l];
            for (let i = 0; i < line.length - 1; i++) {
                const a = line[i];
                const b = line[i + 1];
                // Antimeridian (+/-180) sıçrama çizgisi oluşturma
                if (Math.abs(a[0] - b[0]) > 180) continue;

                const va = this.latLonToVector3(a[1], a[0], radius);
                const vb = this.latLonToVector3(b[1], b[0], radius);
                positions.push(va.x, va.y, va.z, vb.x, vb.y, vb.z);
            }
        }

        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

        const mat = new THREE.LineBasicMaterial({
            color: 0xe2e8f0,
            transparent: true,
            opacity: 0.34,
            depthWrite: false
        });

        this.bordersLines = new THREE.LineSegments(geom, mat);
        this.globeGroup.add(this.bordersLines);

        // Aktif (hover / seçili) ülke parlayan sınır çizgileri için konteyner
        this.activeBorderGroup = new THREE.Group();
        this.globeGroup.add(this.activeBorderGroup);
    }

    /**
     * Hover ve seçili ülkenin içini tam harita sınırlarıyla dolduran şeffaf overlay katmanı
     * (Yalnızca ülke değiştiğinde yeniden boyanır — 0 sürekli CPU maliyeti!)
     */
    createHighlightLayer() {
        this.highlightCanvas = document.createElement('canvas');
        this.highlightCanvas.width = 2048;
        this.highlightCanvas.height = 1024;
        this.highlightCtx = this.highlightCanvas.getContext('2d');

        this.highlightTexture = new THREE.CanvasTexture(this.highlightCanvas);
        this.highlightTexture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

        const geom = new THREE.SphereGeometry(1.0014, 96, 64);
        const mat = new THREE.MeshBasicMaterial({
            map: this.highlightTexture,
            transparent: true,
            depthWrite: false
        });

        this.highlightMesh = new THREE.Mesh(geom, mat);
        this.globeGroup.add(this.highlightMesh);
    }

    /**
     * İşaret parmağı / lazer hedefi için küre yüzeyine yapışan 3D hedef halkası
     */
    createSurfaceReticle() {
        const group = new THREE.Group();

        const innerDot = new THREE.Mesh(
            new THREE.CircleGeometry(0.009, 24),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, depthTest: false })
        );
        const outerRing = new THREE.Mesh(
            new THREE.RingGeometry(0.015, 0.022, 32),
            new THREE.MeshBasicMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: 0.9,
                side: THREE.DoubleSide,
                depthTest: false
            })
        );
        group.add(innerDot);
        group.add(outerRing);
        group.visible = false;
        group.renderOrder = 20;

        this.surfaceReticle = group;
        this.globeGroup.add(this.surfaceReticle);
    }

    createAtmosphere() {
        const atmosphereGeometry = new THREE.SphereGeometry(1.10, 64, 48);
        const atmosphereMaterial = new THREE.ShaderMaterial({
            vertexShader: `
                varying vec3 vNormal;
                void main() {
                    vNormal = normalize(normalMatrix * normal);
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                varying vec3 vNormal;
                void main() {
                    float intensity = pow(0.62 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.8);
                    vec3 atmosphereColor = vec3(0.28, 0.65, 1.0);
                    gl_FragColor = vec4(atmosphereColor, clamp(intensity, 0.0, 1.0) * 0.7);
                }
            `,
            blending: THREE.AdditiveBlending,
            side: THREE.BackSide,
            transparent: true,
            depthWrite: false
        });

        this.atmosphere = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
        this.scene.add(this.atmosphere);
    }

    createStars() {
        const starCount = 2400;
        const positions = new Float32Array(starCount * 3);
        const colors = new Float32Array(starCount * 3);

        for (let i = 0; i < starCount; i++) {
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            const r = 60 + Math.random() * 110;

            positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
            positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
            positions[i * 3 + 2] = r * Math.cos(phi);

            const tint = Math.random();
            if (tint < 0.2) {
                colors[i * 3] = 0.75; colors[i * 3 + 1] = 0.88; colors[i * 3 + 2] = 1.0;
            } else if (tint < 0.35) {
                colors[i * 3] = 1.0; colors[i * 3 + 1] = 0.92; colors[i * 3 + 2] = 0.8;
            } else {
                colors[i * 3] = 0.95; colors[i * 3 + 1] = 0.97; colors[i * 3 + 2] = 1.0;
            }
        }

        const starGeometry = new THREE.BufferGeometry();
        starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        starGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

        const starMaterial = new THREE.PointsMaterial({
            size: 0.45,
            vertexColors: true,
            transparent: true,
            opacity: 0.85,
            sizeAttenuation: true
        });

        this.stars = new THREE.Points(starGeometry, starMaterial);
        this.scene.add(this.stars);
    }

    // ================================================================
    // COĞRAFİ KOORDİNAT MATEMATİĞİ (Three.js SphereGeometry ile %100 uyumlu)
    // ================================================================

    latLonToVector3(lat, lon, radius = 1) {
        const phi = ((lon + 180) * Math.PI) / 180;
        const theta = ((90 - lat) * Math.PI) / 180;
        const sinTheta = Math.sin(theta);

        return new THREE.Vector3(
            -radius * sinTheta * Math.cos(phi),
            radius * Math.cos(theta),
            radius * sinTheta * Math.sin(phi)
        );
    }

    localPointToLatLon(localVec) {
        const r = localVec.length() || 1;
        const ny = Math.max(-1, Math.min(1, localVec.y / r));
        const lat = (Math.asin(ny) * 180) / Math.PI;

        let phi = Math.atan2(localVec.z, -localVec.x);
        if (phi < 0) phi += Math.PI * 2;
        const lon = (phi * 180) / Math.PI - 180;

        return { lat, lon };
    }

    // ================================================================
    // ÜLKE SEÇİMİ & RAYCASTING (İşaret Parmağı + Fare)
    // ================================================================

    /**
     * Ekran üzerindeki normalize (0..1) koordinattan küreye ışın yollar.
     * Ülkeye denk gelirse hover vurgusunu ve 3D hedef noktasını günceller.
     */
    pickAtScreen(screenX, screenY, showReticle = true) {
        if (!this.globeMesh || !this.camera) return { hit: false, country: null };

        this._ndc.set(screenX * 2 - 1, -(screenY * 2 - 1));
        this.raycaster.setFromCamera(this._ndc, this.camera);

        const hits = this.raycaster.intersectObject(this.globeMesh, false);
        if (!hits.length) {
            if (this.surfaceReticle) this.surfaceReticle.visible = false;
            this.setHoveredCountry(null);
            return { hit: false, country: null };
        }

        const worldPt = hits[0].point;
        this._localPt.copy(worldPt);
        this.globeGroup.worldToLocal(this._localPt);

        // 3D yüzey hedef noktasını konumlandır (yerel uzayda yüzeye tam teğet!)
        if (this.surfaceReticle) {
            this.surfaceReticle.visible = showReticle;
            this._normalVec.copy(this._localPt).normalize();
            this.surfaceReticle.position.copy(this._normalVec).multiplyScalar(1.006);
            this.surfaceReticle.quaternion.setFromUnitVectors(this._zAxis, this._normalVec);
        }

        const { lat, lon } = this.localPointToLatLon(this._localPt);
        const country = this.countryIndex ? this.countryIndex.findCountryAt(lat, lon) : null;

        this.setHoveredCountry(country);

        return { hit: true, lat, lon, country };
    }

    hideReticle() {
        if (this.surfaceReticle) this.surfaceReticle.visible = false;
    }

    setHoveredCountry(country) {
        const prevKey = this.hoveredCountry ? this.hoveredCountry.key : null;
        const nextKey = country ? country.key : null;
        if (prevKey === nextKey) return;

        this.hoveredCountry = country;
        this._refreshCountryHighlights();

        if (this.onCountryHover) {
            this.onCountryHover(country);
        }
    }

    selectCountry(country) {
        const prevKey = this.selectedCountry ? this.selectedCountry.key : null;
        const nextKey = country ? country.key : null;
        this.selectedCountry = country;

        if (prevKey !== nextKey) {
            this._refreshCountryHighlights();
        }
        if (country) {
            this.markInteraction();
        }
        if (this.onCountrySelect) {
            this.onCountrySelect(country);
        }
    }

    clearSelection() {
        this.selectCountry(null);
    }

    _refreshCountryHighlights() {
        const hKey = this.hoveredCountry ? this.hoveredCountry.key : null;
        const sKey = this.selectedCountry ? this.selectedCountry.key : null;

        if (hKey === this._lastDrawnHoverKey && sKey === this._lastDrawnSelectedKey) return;
        this._lastDrawnHoverKey = hKey;
        this._lastDrawnSelectedKey = sKey;

        // 1. Canvas dolgu katmanını yeniden boya (yalnızca değiştiğinde!)
        const ctx = this.highlightCtx;
        const w = this.highlightCanvas.width;
        const h = this.highlightCanvas.height;
        ctx.clearRect(0, 0, w, h);

        if (this.selectedCountry) {
            ctx.fillStyle = 'rgba(251, 191, 36, 0.34)';
            this._drawCountryPolygonsOnCanvas(ctx, this.selectedCountry, w, h, true, false);
        }
        if (this.hoveredCountry && (!this.selectedCountry || this.hoveredCountry.key !== this.selectedCountry.key)) {
            ctx.fillStyle = 'rgba(56, 189, 248, 0.36)';
            this._drawCountryPolygonsOnCanvas(ctx, this.hoveredCountry, w, h, true, false);
        }
        this.highlightTexture.needsUpdate = true;

        // 2. Parlayan 3D sınır konturlarını güncelle
        this._updateBorderHighlight('hover', this.hoveredCountry, 0x38bdf8, 1.0045);
        this._updateBorderHighlight('selected', this.selectedCountry, 0xfbbf24, 1.0052);
    }

    _updateBorderHighlight(slot, country, hexColor, radius) {
        const prop = slot === 'hover' ? 'hoverBorderLines' : 'selectedBorderLines';
        if (this[prop]) {
            this.activeBorderGroup.remove(this[prop]);
            this[prop].geometry.dispose();
            this[prop].material.dispose();
            this[prop] = null;
        }
        if (!country) return;

        const positions = [];
        for (const poly of country.polygons) {
            for (const ring of poly.rings) {
                for (let i = 0; i < ring.length - 1; i++) {
                    const a = ring[i];
                    const b = ring[i + 1];
                    if (Math.abs(a[0] - b[0]) > 180) continue;
                    const va = this.latLonToVector3(a[1], a[0], radius);
                    const vb = this.latLonToVector3(b[1], b[0], radius);
                    positions.push(va.x, va.y, va.z, vb.x, vb.y, vb.z);
                }
            }
        }
        if (!positions.length) return;

        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        const mat = new THREE.LineBasicMaterial({
            color: hexColor,
            transparent: true,
            opacity: 0.95
        });

        const lines = new THREE.LineSegments(geom, mat);
        this[prop] = lines;
        this.activeBorderGroup.add(lines);
    }

    _drawCountryPolygonsOnCanvas(ctx, country, w, h, doFill, doStroke) {
        for (const poly of country.polygons) {
            ctx.beginPath();
            for (const ring of poly.rings) {
                if (!ring.length) continue;
                let prevLon = ring[0][0];
                ctx.moveTo(((ring[0][0] + 180) / 360) * w, ((90 - ring[0][1]) / 180) * h);
                for (let i = 1; i < ring.length; i++) {
                    const lon = ring[i][0];
                    const lat = ring[i][1];
                    const px = ((lon + 180) / 360) * w;
                    const py = ((90 - lat) / 180) * h;
                    if (Math.abs(lon - prevLon) > 180) {
                        ctx.moveTo(px, py);
                    } else {
                        ctx.lineTo(px, py);
                    }
                    prevLon = lon;
                }
                ctx.closePath();
            }
            if (doFill) ctx.fill('evenodd');
            if (doStroke) ctx.stroke();
        }
    }

    // ================================================================
    // GESTURE & FARE KONTROL API'Sİ
    // ================================================================

    markInteraction() {
        this.lastInteractionTime = performance.now();
        this.autoRotate = false;
    }

    /**
     * Sanal Joystick sürekli dönüş hızı (rad/sn, 60 FPS animasyon döngüsünde akıcı uygulanır)
     * normX, normY: [-1 .. +1] joystick vektörü
     */
    setJoystickInput(normX, normY) {
        this.markInteraction();
        this.isBraking = false;
        this.velocityX = 0;
        this.velocityY = 0;

        // Yakınlaştıkça kontrol hassaslaşır ama asla ağırlaşmaz (min 0.42x)
        const zoomScale = Math.max(0.42, (this.currentZoom - 1.0) / 1.75);
        this.joyVelY = normX * 2.5 * zoomScale;
        this.joyVelX = normY * 1.9 * zoomScale;
    }

    clearJoystickInput() {
        this.joyVelX = 0;
        this.joyVelY = 0;
    }

    /**
     * Sürekli akıcı zoom hızı (👍: negatif = yaklaş, 👎: pozitif = uzaklaş)
     */
    setZoomVelocity(vel) {
        if (vel !== 0) {
            this.markInteraction();
            this.isBraking = false;
        }
        this.zoomVel = vel;
    }

    /**
     * Küreyi döndür (fare sürükleme için)
     * deltaX, deltaY: normalize ekran hareketi
     */
    rotateBy(deltaX, deltaY) {
        this.markInteraction();
        this.isBraking = false;
        this.joyVelX = 0;
        this.joyVelY = 0;

        const zoomScale = Math.max(0.32, (this.currentZoom - 1.0) / 1.75);
        const rotY = deltaX * 3.2 * zoomScale;
        const rotX = deltaY * 2.6 * zoomScale;

        this.targetRotationY += rotY;
        this.targetRotationX = Math.max(-1.35, Math.min(1.35, this.targetRotationX + rotX));

        this.velocityY = rotY * 10;
        this.velocityX = rotX * 10;
    }

    /**
     * Hedef zoom'u doğrudan ayarla
     */
    setTargetZoom(zoomValue) {
        this.markInteraction();
        this.isBraking = false;
        this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoomValue));
    }

    /**
     * Göreceli zoom (fare tekerleği ve butonlar için)
     */
    zoomBy(delta) {
        this.zoomVel = 0;
        this.setTargetZoom(this.targetZoom + delta);
    }

    /**
     * Yumruk hareketi — küreyi yumuşak ama kesin frenler (diğer hareketleri kalıcı kilitlemez!)
     */
    brake() {
        this.markInteraction();
        this.isBraking = true;
        this.velocityX = 0;
        this.velocityY = 0;
        this.joyVelX = 0;
        this.joyVelY = 0;
        this.zoomVel = 0;
        this.targetRotationX = this.currentRotationX;
        this.targetRotationY = this.currentRotationY;
        this.targetZoom = this.currentZoom;
    }

    releaseBrake() {
        this.isBraking = false;
    }

    /**
     * Belirli bir enlem/boylama yumuşakça dön (örn. başlangıç veya ülke odağı)
     */
    focusOn(lat, lon, zoom = null) {
        this.markInteraction();
        this.velocityX = 0;
        this.velocityY = 0;
        this.joyVelX = 0;
        this.joyVelY = 0;
        this.zoomVel = 0;
        this.targetRotationX = Math.max(-1.35, Math.min(1.35, (lat * Math.PI) / 180));
        this.targetRotationY = -((90 + lon) * Math.PI) / 180;
        if (zoom !== null) {
            this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoom));
        }
    }

    reset() {
        this.velocityX = 0;
        this.velocityY = 0;
        this.joyVelX = 0;
        this.joyVelY = 0;
        this.zoomVel = 0;
        this.targetRotationX = this.defaultRotX;
        this.targetRotationY = this.defaultRotY;
        this.targetZoom = this.defaultZoom;
        this.isBraking = false;
        this.clearSelection();
        this.setHoveredCountry(null);
        this.autoRotate = this.autoRotateEnabled;
    }

    // ================================================================
    // FARE YEDEK KONTROLÜ (Kamerasız / Test Amaçlı)
    // ================================================================

    setupMouseControls() {
        const el = this.renderer.domElement;

        el.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            this.isMouseDragging = true;
            this.mouseMovedDist = 0;
            this.mouseDownPos = { x: e.clientX, y: e.clientY };
            this.lastMousePos = { x: e.clientX, y: e.clientY };
            el.setPointerCapture(e.pointerId);
        });

        el.addEventListener('pointermove', (e) => {
            const rect = el.getBoundingClientRect();
            const sx = (e.clientX - rect.left) / rect.width;
            const sy = (e.clientY - rect.top) / rect.height;

            if (this.isMouseDragging) {
                const dx = (e.clientX - this.lastMousePos.x) / rect.width;
                const dy = (e.clientY - this.lastMousePos.y) / rect.height;
                this.mouseMovedDist += Math.hypot(e.clientX - this.lastMousePos.x, e.clientY - this.lastMousePos.y);
                this.lastMousePos = { x: e.clientX, y: e.clientY };
                this.rotateBy(dx * 1.4, dy * 1.4);
            } else {
                // Fareyle üzerine gelince ülke önizle
                this.pickAtScreen(sx, sy, false);
            }
        });

        el.addEventListener('pointerup', (e) => {
            if (!this.isMouseDragging) return;
            this.isMouseDragging = false;
            try { el.releasePointerCapture(e.pointerId); } catch (_) {}

            // Sürükleme değilse tıklama -> ülkeyi seç!
            if (this.mouseMovedDist < 6) {
                const rect = el.getBoundingClientRect();
                const sx = (e.clientX - rect.left) / rect.width;
                const sy = (e.clientY - rect.top) / rect.height;
                const res = this.pickAtScreen(sx, sy, false);
                if (res.hit && res.country) {
                    this.selectCountry(res.country);
                } else {
                    this.clearSelection();
                }
            }
        });

        el.addEventListener('wheel', (e) => {
            e.preventDefault();
            this.zoomBy(e.deltaY * 0.0018);
        }, { passive: false });
    }

    // ================================================================
    // 60 FPS DELTA-TIME ANİMASYON DÖNGÜSÜ
    // ================================================================

    animate() {
        requestAnimationFrame(() => this.animate());

        const now = performance.now();
        const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
        this.lastFrameTime = now;

        // FPS sayacı (saniyede 1 DOM güncellemesi)
        this.frameCount++;
        if (now - this.lastFpsTime >= 1000) {
            this.fps = Math.round((this.frameCount * 1000) / (now - this.lastFpsTime));
            this.frameCount = 0;
            this.lastFpsTime = now;
            if (this.fpsEl) {
                this.fpsEl.textContent = this.fps;
                this.fpsEl.style.color = this.fps >= 45 ? '#22c55e' : this.fps >= 25 ? '#f59e0b' : '#ef4444';
            }
        }

        // Etkileşim yoksa belirli süre sonra nazik oto-dönüşe geç
        if (
            this.autoRotateEnabled &&
            !this.autoRotate &&
            !this.isBraking &&
            !this.selectedCountry &&
            (now - this.lastInteractionTime > this.autoRotateDelayMs)
        ) {
            this.autoRotate = true;
        }

        if (this.autoRotate && !this.isBraking) {
            this.targetRotationY += this.autoRotateSpeed * dt;
        } else if (!this.isBraking) {
            // 1. Sanal Joystick sürekli 60 FPS dönüşü
            if (this.joyVelY !== 0 || this.joyVelX !== 0) {
                this.targetRotationY += this.joyVelY * dt;
                this.targetRotationX = Math.max(-1.35, Math.min(1.35, this.targetRotationX + this.joyVelX * dt));
            } else if (!this.isMouseDragging && (Math.abs(this.velocityY) > 0.001 || Math.abs(this.velocityX) > 0.001)) {
                // 2. Fare sürükleme sonrası atalet sönümlemesi
                this.targetRotationY += this.velocityY * dt * 0.18;
                this.targetRotationX = Math.max(-1.35, Math.min(1.35, this.targetRotationX + this.velocityX * dt * 0.18));
                const damp = Math.exp(-6.5 * dt);
                this.velocityY *= damp;
                this.velocityX *= damp;
            }
        }

        // Sürekli akıcı zoom (👍 / 👎)
        if (!this.isBraking && this.zoomVel !== 0) {
            this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.targetZoom + this.zoomVel * dt));
        }

        // Frame-rate bağımsız yumuşak geçiş (hızlı, lastiksiz tepki)
        const rotLerp = 1 - Math.exp(-15 * dt);
        const zoomLerp = 1 - Math.exp(-13 * dt);

        this.currentRotationX += (this.targetRotationX - this.currentRotationX) * rotLerp;
        this.currentRotationY += (this.targetRotationY - this.currentRotationY) * rotLerp;
        this.currentZoom += (this.targetZoom - this.currentZoom) * zoomLerp;

        this.globeGroup.rotation.x = this.currentRotationX;
        this.globeGroup.rotation.y = this.currentRotationY;
        this.camera.position.z = this.currentZoom;

        if (this.stars) {
            this.stars.rotation.y += 0.004 * dt;
        }

        this.renderer.render(this.scene, this.camera);
    }

    onResize() {
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }
}

window.GlobeController = GlobeController;
